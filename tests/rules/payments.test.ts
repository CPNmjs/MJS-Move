import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { createEnv, dbAs, inOneDay, seed, seedBooking, seedRide, seedUser } from './helpers';

let env: RulesTestEnvironment;
let DEP: Timestamp;

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  DEP = inOneDay();
  for (const u of ['driver', 'alice', 'bob', 'eve']) await seedUser(env, u);
});

const payment = (bookingId: string, passengerId: string, amountCents: number, overrides: Record<string, unknown> = {}) => ({
  rideId: 'r1',
  bookingId,
  driverId: 'driver',
  passengerId,
  driverName: 'Driver T.',
  passengerName: `${passengerId} Test`,
  rideDate: DEP,
  rideLabel: 'Annemasse → MJS',
  amountCents,
  status: 'PENDING',
  createdAt: serverTimestamp(),
  receivedAt: null,
  cancelledAt: null,
  ...overrides,
});

/** Clôture telle que faite par rideService.completeRide. */
function complete(db: Firestore, shares: Record<string, number>, payments: Array<[string, string, number]>, extra?: (b: ReturnType<typeof writeBatch>, db: Firestore) => void) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'rides', 'r1'), {
    status: 'COMPLETED',
    completedAt: serverTimestamp(),
    finalShares: shares,
    pendingCount: 0,
    passengerKm: 64,
  });
  for (const [bookingId, passengerId, amount] of payments) {
    batch.set(doc(db, 'payments', bookingId), payment(bookingId, passengerId, amount));
  }
  extra?.(batch, db);
  return batch.commit();
}

describe('clôture et création des paiements', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 2, pendingCount: 1 });
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { status: 'CONFIRMED' });
    // 1192 c ÷ 2 passagers : alice coefficient 1 → 596 ; bob coefficient 0,5 → 298.
    await seedBooking(env, 'r1', 'driver', 'bob', DEP, { status: 'CONFIRMED', coefficient: 0.5 });
    await seedBooking(env, 'r1', 'driver', 'eve', DEP); // PENDING → clôturée
  });

  it('le conducteur clôture : parts figées + paiements PENDING + demandes en attente closes', async () => {
    await assertSucceeds(
      complete(dbAs(env, 'driver'), { r1_alice: 596, r1_bob: 298 }, [
        ['r1_alice', 'alice', 596],
        ['r1_bob', 'bob', 298],
      ], (b, db) => b.update(doc(db, 'bookings', 'r1_eve'), { status: 'CANCELLED', decidedAt: serverTimestamp() })),
    );
  });

  it('montant différent de la part figée : refusé', async () => {
    await assertFails(
      complete(dbAs(env, 'driver'), { r1_alice: 596, r1_bob: 298 }, [
        ['r1_alice', 'alice', 1],
        ['r1_bob', 'bob', 298],
      ]),
    );
  });

  it('parts incomplètes ou paiement pour une réservation non confirmée : refusé', async () => {
    await assertFails(complete(dbAs(env, 'driver'), { r1_alice: 596 }, [['r1_alice', 'alice', 596]]));
    await assertFails(
      complete(dbAs(env, 'driver'), { r1_alice: 596, r1_eve: 298 }, [
        ['r1_alice', 'alice', 596],
        ['r1_eve', 'eve', 298],
      ]),
    );
  });

  it('un passager ne peut pas créer de paiement ni clôturer', async () => {
    await assertFails(setDoc(doc(dbAs(env, 'alice'), 'payments', 'r1_alice'), payment('r1_alice', 'alice', 596)));
    await assertFails(
      updateDoc(doc(dbAs(env, 'alice'), 'rides', 'r1'), {
        status: 'COMPLETED',
        completedAt: serverTimestamp(),
        finalShares: {},
        pendingCount: 0,
        passengerKm: 0,
      }),
    );
  });

  it('paiement hors clôture (trajet resté OPEN) : refusé', async () => {
    const db = dbAs(env, 'driver');
    await assertFails(setDoc(doc(db, 'payments', 'r1_alice'), payment('r1_alice', 'alice', 596)));
  });
});

describe('cycle de vie des paiements', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, status: 'COMPLETED', seatsTaken: 2 });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'payments', 'r1_alice'), payment('r1_alice', 'alice', 596, { createdAt: Timestamp.now() }));
      await setDoc(doc(db, 'payments', 'r1_bob'), payment('r1_bob', 'bob', 298, { createdAt: Timestamp.now() }));
    });
  });

  it('lecture : conducteur et passager concerné uniquement', async () => {
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'payments', 'r1_alice')));
    await assertSucceeds(getDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_alice')));
    await assertFails(getDoc(doc(dbAs(env, 'bob'), 'payments', 'r1_alice')));
    await assertSucceeds(getDocs(query(collection(dbAs(env, 'bob'), 'payments'), where('passengerId', '==', 'bob'))));
    await assertFails(getDocs(collection(dbAs(env, 'bob'), 'payments')));
  });

  it('seul le conducteur passe PENDING → RECEIVED (§27)', async () => {
    const received = { status: 'RECEIVED', receivedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'payments', 'r1_alice'), received));
    await assertSucceeds(updateDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_alice'), received));
    // RECEIVED est final
    await assertFails(
      updateDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_alice'), { status: 'CANCELLED', cancelledAt: serverTimestamp() }),
    );
  });

  it('seul le conducteur passe PENDING → CANCELLED, sans toucher au montant', async () => {
    await assertFails(
      updateDoc(doc(dbAs(env, 'bob'), 'payments', 'r1_bob'), { status: 'CANCELLED', cancelledAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_bob'), {
        status: 'CANCELLED',
        cancelledAt: serverTimestamp(),
        amountCents: 0,
      }),
    );
    await assertSucceeds(
      updateDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_bob'), { status: 'CANCELLED', cancelledAt: serverTimestamp() }),
    );
  });

  it('validation groupée en batch', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    for (const id of ['r1_alice', 'r1_bob']) {
      batch.update(doc(db, 'payments', id), { status: 'RECEIVED', receivedAt: serverTimestamp() });
    }
    await assertSucceeds(batch.commit());
  });

  it('suppression interdite', async () => {
    await assertFails(deleteDoc(doc(dbAs(env, 'driver'), 'payments', 'r1_alice')));
  });
});

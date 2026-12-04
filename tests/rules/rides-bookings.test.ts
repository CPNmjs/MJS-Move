import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  createEnv,
  dbAs,
  inOneDay,
  newBookingData,
  newRideData,
  seed,
  seedBooking,
  seedRide,
  seedUser,
  snapshotData,
} from './helpers';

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
  for (const u of ['driver', 'alice', 'bob', 'carol']) await seedUser(env, u);
  await seedUser(env, 'admin', { role: 'ADMIN' });
});

/** Demande de place telle que faite par bookingService.requestSeat (booking + pendingCount+1). */
async function requestSeat(db: Firestore, rideId: string, passengerId: string, driverId = 'driver', pendingCount = 0) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'bookings', `${rideId}_${passengerId}`), newBookingData(rideId, driverId, passengerId, DEP));
  batch.update(doc(db, 'rides', rideId), { pendingCount: pendingCount + 1 });
  return batch.commit();
}

describe('rides — création', () => {
  it('le conducteur publie un trajet valide (batch de plusieurs occurrences)', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.set(doc(db, 'rides', 'r1'), newRideData('driver', { departureAt: DEP }));
    batch.set(doc(db, 'rides', 'r2'), newRideData('driver', { departureAt: DEP, recurrenceGroupId: 'g1' }));
    batch.update(doc(db, 'users', 'driver'), { lastTollCents: 250 });
    await assertSucceeds(batch.commit());
  });

  it('accepte un snapshot arrondi aux 5 centimes (FIVE_CENTS)', async () => {
    const r = doc(dbAs(env, 'driver'), 'rides', 'r1');
    await assertSucceeds(setDoc(r, newRideData('driver', { snapshot: snapshotData({ rounding: 'FIVE_CENTS' }) })));
  });

  it('refuse un trajet invalide', async () => {
    const db = dbAs(env, 'driver');
    const r = doc(db, 'rides', 'r1');
    await assertFails(setDoc(r, newRideData('alice'))); // pour un autre conducteur
    await assertFails(setDoc(r, newRideData('driver', { seatsTaken: 1 })));
    await assertFails(setDoc(r, newRideData('driver', { seatsTotal: 0 })));
    await assertFails(setDoc(r, newRideData('driver', { status: 'COMPLETED' })));
    await assertFails(setDoc(r, newRideData('driver', { snapshot: snapshotData({ calculatedTripCostCents: 1 }) })));
    await assertFails(setDoc(r, newRideData('driver', { snapshot: snapshotData({ rounding: 'TWO_CENTS' }) })));
    await assertFails(
      setDoc(r, newRideData('driver', { departure: { label: 'x', city: 'x', location: { lat: 46.193412, lng: 6.234 } } })),
    );
    const { snapshot: _omit, ...withoutSnapshot } = newRideData('driver');
    void _omit;
    await assertFails(setDoc(r, withoutSnapshot));
  });

  it('lecture par utilisateurs actifs, suppression interdite', async () => {
    await seedRide(env, 'r1', 'driver');
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'rides', 'r1')));
    await assertFails(deleteDoc(doc(dbAs(env, 'driver'), 'rides', 'r1')));
  });
});

describe('rides — mises à jour', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP });
  });

  it('le conducteur modifie le péage (snapshot cohérent)', async () => {
    const ok = snapshotData({ tollUsedCents: 400, calculatedTripCostCents: 1342 });
    await assertSucceeds(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { snapshot: ok }));
    const bad = snapshotData({ fuelPriceUsedCents: 100, tollUsedCents: 400, calculatedTripCostCents: 1342 });
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { snapshot: bad }));
  });

  it('champs non modifiables et tiers', async () => {
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { seatsTotal: 8 }));
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { driverId: 'alice' }));
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { seatsTaken: 4 })); // > seatsTotal
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'rides', 'r1'), { pendingCount: 5 }));
    await assertFails(
      updateDoc(doc(dbAs(env, 'alice'), 'rides', 'r1'), { status: 'CANCELLED', cancelledAt: serverTimestamp() }),
    );
  });

  it('annulation par le conducteur (ou modération ADMIN)', async () => {
    const change = { status: 'CANCELLED', cancelledAt: serverTimestamp(), pendingCount: 0 };
    await assertSucceeds(updateDoc(doc(dbAs(env, 'admin'), 'rides', 'r1'), change));
    await seedRide(env, 'r2', 'driver', { departureAt: DEP });
    await assertSucceeds(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r2'), change));
    await assertFails(
      updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r2'), { status: 'OPEN', cancelledAt: null }),
    );
  });
});

describe('bookings — demande de place', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP });
  });

  it('le passager demande une place (id déterministe + compteur)', async () => {
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), 'r1', 'alice'));
  });

  it('fonctionne en transaction comme bookingService.requestSeat', async () => {
    const db = dbAs(env, 'alice');
    await assertSucceeds(
      runTransaction(db, async (tx) => {
        const ride = await tx.get(doc(db, 'rides', 'r1'));
        const existing = await tx.get(doc(db, 'bookings', 'r1_alice'));
        expect(existing.exists()).toBe(false);
        tx.set(doc(db, 'bookings', 'r1_alice'), newBookingData('r1', 'driver', 'alice', DEP));
        tx.update(ride.ref, { pendingCount: (ride.data()?.pendingCount as number) + 1 });
      }),
    );
  });

  it('refuse id non déterministe, sans compteur, sur son propre trajet, pour un autre', async () => {
    const db = dbAs(env, 'alice');
    await assertFails(setDoc(doc(db, 'bookings', 'random'), newBookingData('r1', 'driver', 'alice', DEP)));
    await assertFails(setDoc(doc(db, 'bookings', 'r1_alice'), newBookingData('r1', 'driver', 'alice', DEP)));
    await assertFails(requestSeat(db, 'r1', 'bob'));
    await assertFails(requestSeat(dbAs(env, 'driver'), 'r1', 'driver'));
    await assertFails(
      setDoc(doc(db, 'bookings', 'r1_alice'), newBookingData('r1', 'driver', 'alice', DEP, { status: 'CONFIRMED' })),
    );
  });

  it('empêche les doublons', async () => {
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), 'r1', 'alice'));
    await assertFails(requestSeat(dbAs(env, 'alice'), 'r1', 'alice', 'driver', 1));
  });

  it('nouvelle demande possible après refus', async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { status: 'REJECTED' });
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), 'r1', 'alice'));
  });

  it('refuse une demande sur un trajet complet ou non ouvert', async () => {
    await seedRide(env, 'full', 'driver', { departureAt: DEP, seatsTotal: 1, seatsTaken: 1 });
    await assertFails(requestSeat(dbAs(env, 'alice'), 'full', 'alice'));
    await seedRide(env, 'done', 'driver', { departureAt: DEP, status: 'COMPLETED' });
    await assertFails(requestSeat(dbAs(env, 'alice'), 'done', 'alice'));
  });

  it("confidentialité : un tiers ne lit pas la réservation d'un autre", async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP);
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'bookings', 'r1_alice')));
    await assertSucceeds(getDoc(doc(dbAs(env, 'driver'), 'bookings', 'r1_alice')));
    await assertFails(getDoc(doc(dbAs(env, 'bob'), 'bookings', 'r1_alice')));
    await assertFails(getDocs(collection(dbAs(env, 'bob'), 'bookings')));
    await assertSucceeds(getDocs(query(collection(dbAs(env, 'bob'), 'bookings'), where('passengerId', '==', 'bob'))));
    await assertSucceeds(getDocs(query(collection(dbAs(env, 'driver'), 'bookings'), where('driverId', '==', 'driver'))));
  });
});

describe('bookings — décision du conducteur', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTotal: 1, pendingCount: 2 });
    await seedBooking(env, 'r1', 'driver', 'alice', DEP);
    await seedBooking(env, 'r1', 'driver', 'bob', DEP);
  });

  const decide = (db: Firestore, bookingId: string, status: string, ride: Record<string, number>) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', bookingId), { status, decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', 'r1'), { ...ride, lastDecisionId: bookingId });
    return batch.commit();
  };

  it('accepte : CONFIRMED + seatsTaken+1 + pendingCount-1', async () => {
    await assertSucceeds(decide(dbAs(env, 'driver'), 'r1_alice', 'CONFIRMED', { seatsTaken: 1, pendingCount: 1 }));
  });

  it('anti-surbooking : impossible de dépasser seatsTotal', async () => {
    await assertSucceeds(decide(dbAs(env, 'driver'), 'r1_alice', 'CONFIRMED', { seatsTaken: 1, pendingCount: 1 }));
    await assertFails(decide(dbAs(env, 'driver'), 'r1_bob', 'CONFIRMED', { seatsTaken: 2, pendingCount: 0 }));
  });

  it('accepte sans mettre à jour les compteurs : refusé', async () => {
    const db = dbAs(env, 'driver');
    await assertFails(updateDoc(doc(db, 'bookings', 'r1_alice'), { status: 'CONFIRMED', decidedAt: serverTimestamp() }));
  });

  it('refuse : REJECTED + pendingCount-1', async () => {
    await assertSucceeds(decide(dbAs(env, 'driver'), 'r1_alice', 'REJECTED', { pendingCount: 1 }));
  });

  it("le passager ne peut pas s'auto-confirmer", async () => {
    await assertFails(decide(dbAs(env, 'alice'), 'r1_alice', 'CONFIRMED', { seatsTaken: 1, pendingCount: 1 }));
  });
});

describe('bookings — annulation par le passager', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 1, pendingCount: 1 });
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { status: 'CONFIRMED' });
    await seedBooking(env, 'r1', 'driver', 'bob', DEP);
  });

  const cancel = (db: Firestore, bookingId: string, ride: Record<string, number>) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', bookingId), { status: 'CANCELLED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', 'r1'), ride);
    return batch.commit();
  };

  it("l'annulation d'une place confirmée libère la place", async () => {
    await assertSucceeds(cancel(dbAs(env, 'alice'), 'r1_alice', { seatsTaken: 0 }));
  });

  it("annulation d'une demande en attente", async () => {
    await assertSucceeds(cancel(dbAs(env, 'bob'), 'r1_bob', { pendingCount: 0 }));
  });

  it('compteurs incohérents ou réservation d’un autre : refusé', async () => {
    await assertFails(cancel(dbAs(env, 'alice'), 'r1_alice', { seatsTaken: 1, pendingCount: 0 }));
    await assertFails(cancel(dbAs(env, 'alice'), 'r1_bob', { pendingCount: 0 }));
  });

  it('annulation du trajet par le conducteur : réservations clôturées', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.update(doc(db, 'rides', 'r1'), { status: 'CANCELLED', cancelledAt: serverTimestamp(), pendingCount: 0 });
    batch.update(doc(db, 'bookings', 'r1_alice'), { status: 'CANCELLED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'bookings', 'r1_bob'), { status: 'CANCELLED', decidedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
  });

  it('suppression interdite', async () => {
    await seed(env, async () => undefined);
    await assertFails(deleteDoc(doc(dbAs(env, 'alice'), 'bookings', 'r1_alice')));
  });
});

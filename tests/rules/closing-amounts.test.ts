/**
 * [securite-cloture] Montants de clôture vérifiés par les rules : part attendue =
 * snapshot.calculatedTripCostCents × booking.coefficient ÷ ride.seatsTaken, tolérance ± 1 pas d'arrondi
 * (CENT 1 c, FIVE_CENTS 5 c, TEN_CENTS 10 c, FIFTY_CENTS 50 c).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, Timestamp, writeBatch, type Firestore } from 'firebase/firestore';
import { createEnv, dbAs, inOneDay, seedBooking, seedRide, seedUser, snapshotData } from './helpers';

let env: RulesTestEnvironment;
let DEP: Timestamp;
const PASSENGERS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  DEP = inOneDay();
  for (const u of ['driver', 'mallory', ...PASSENGERS]) await seedUser(env, u);
});

const payment = (rideId: string, bookingId: string, passengerId: string, amountCents: number, driverId = 'driver') => ({
  rideId,
  bookingId,
  driverId,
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
});

/** Clôture telle que faite par rideService.completeRide : ride COMPLETED + 1 paiement par part. */
function complete(db: Firestore, rideId: string, shares: Record<string, number>, withPayments = true, driverId = 'driver') {
  const batch = writeBatch(db);
  batch.update(doc(db, 'rides', rideId), {
    status: 'COMPLETED',
    completedAt: serverTimestamp(),
    finalShares: shares,
    pendingCount: 0,
    passengerKm: 64,
  });
  if (withPayments) {
    for (const [bookingId, amount] of Object.entries(shares)) {
      const passengerId = bookingId.slice(rideId.length + 1);
      batch.set(doc(db, 'payments', bookingId), payment(rideId, bookingId, passengerId, amount, driverId));
    }
  }
  return batch.commit();
}

async function setupRide(rounding: string, coefficients: Record<string, number>, extra: Record<string, unknown> = {}) {
  const ids = Object.keys(coefficients);
  await seedRide(env, 'r1', 'driver', {
    departureAt: DEP,
    seatsTotal: 8,
    seatsTaken: ids.length,
    snapshot: snapshotData({ rounding }),
    ...extra,
  });
  for (const p of ids) {
    await seedBooking(env, 'r1', 'driver', p, DEP, { status: 'CONFIRMED', coefficient: coefficients[p] });
  }
}

describe('montants de clôture — arrondi CENT (coût 1192 c, 2 passagers)', () => {
  beforeEach(async () => {
    await setupRide('CENT', { p1: 1, p2: 0.37 });
  });

  it('montants corrects (596 ; 1192 ÷ 2 × 0,37 = 220,52 → 221) : acceptés', async () => {
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 596, r1_p2: 221 }));
  });

  it('tolérance ± 1 centime : 220 (écart 0,52) accepté', async () => {
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 596, r1_p2: 220 }));
  });

  it('montant gonflé au-delà de la tolérance : refusé', async () => {
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 596, r1_p2: 222 }));
    // Part pleine pour un passager à coefficient 0,37 (≤ borne du trajet, mais refusée par le paiement).
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 596, r1_p2: 596 }));
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 1192, r1_p2: 221 }));
  });

  it('montant sous-évalué au-delà de la tolérance : refusé', async () => {
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 590, r1_p2: 221 }));
  });

  it('parts gonflées sans paiement : refusé (borne coût ÷ passagers sur finalShares)', async () => {
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 5000, r1_p2: 221 }, false));
  });

  it('montant non entier : refusé', async () => {
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 596, r1_p2: 220.5 }));
  });
});

describe('montants de clôture — arrondi FIVE_CENTS', () => {
  it('coefficients 1 et 0,5 : 596 → 595 et 298 → 300 acceptés ; 605 refusé', async () => {
    await setupRide('FIVE_CENTS', { p1: 1, p2: 0.5 });
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 605, r1_p2: 300 }));
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 595, r1_p2: 300 }));
  });

  it('8 passagers (limite d’accès aux documents) : accepté', async () => {
    const coefs = [1, 0.5, 0.25, 0.8, 0.66, 0.1, 0, 0.93];
    await setupRide('FIVE_CENTS', Object.fromEntries(PASSENGERS.map((p, i) => [p, coefs[i]!])));
    // 1192 ÷ 8 = 149 → × coefficient, arrondi aux 5 c (miroir de applyMoneyRounding).
    const shares = Object.fromEntries(
      PASSENGERS.map((p, i) => [`r1_${p}`, Math.floor((149 * coefs[i]!) / 5 + 0.5 + 1e-9) * 5]),
    );
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', shares));
  });
});

describe('montants de clôture — garde-fous', () => {
  it('paiement pour une réservation non CONFIRMED : refusé', async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 1, snapshot: snapshotData() });
    await seedBooking(env, 'r1', 'driver', 'p1', DEP, { status: 'CONFIRMED' });
    await seedBooking(env, 'r1', 'driver', 'p2', DEP, { status: 'REJECTED' });
    await assertFails(complete(dbAs(env, 'driver'), 'r1', { r1_p2: 1192 }));
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', { r1_p1: 1192 }));
  });

  it('paiement concernant le trajet d’un autre conducteur : refusé', async () => {
    await setupRide('CENT', { p1: 1 });
    await seedRide(env, 'r2', 'mallory', { departureAt: DEP, seatsTaken: 1, snapshot: snapshotData() });
    await seedBooking(env, 'r2', 'mallory', 'p2', DEP, { status: 'CONFIRMED' });
    const db = dbAs(env, 'mallory');
    // Mallory clôture SON trajet mais glisse un paiement sur la réservation du trajet r1.
    const batch = writeBatch(db);
    batch.update(doc(db, 'rides', 'r2'), {
      status: 'COMPLETED',
      completedAt: serverTimestamp(),
      finalShares: { r2_p2: 1192 },
      pendingCount: 0,
      passengerKm: 32,
    });
    batch.set(doc(db, 'payments', 'r1_p1'), payment('r2', 'r1_p1', 'p1', 1192, 'mallory'));
    await assertFails(batch.commit());
    // Mallory tente de clôturer r1 (pas son trajet).
    await assertFails(complete(dbAs(env, 'mallory'), 'r1', { r1_p1: 1192 }, true, 'mallory'));
  });

  it('clôture sans passager : rien à vérifier, acceptée', async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 0, snapshot: snapshotData() });
    await assertSucceeds(complete(dbAs(env, 'driver'), 'r1', {}));
  });
});

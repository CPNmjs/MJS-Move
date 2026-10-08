/**
 * [securite-cloture] Intégration du VRAI rideService.completeRide contre les rules de contrôle des montants :
 * arrondi FIVE_CENTS, un passager au coefficient 1 et un au coefficient 0,5.
 * Ignoré sans émulateur Auth (cf. services.integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore';
import { applyMoneyRounding } from '../../src/domain/pricing';
import { createEnv, HOME, MJS, seed } from './helpers';

const hasAuthEmulator = !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

vi.stubEnv('VITE_USE_EMULATORS', 'true');
if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  vi.stubEnv('VITE_EMULATOR_HOST', process.env.FIREBASE_AUTH_EMULATOR_HOST.split(':')[0] ?? '127.0.0.1');
}

describe.skipIf(!hasAuthEmulator)('completeRide ↔ rules (montants de clôture)', () => {
  let env: RulesTestEnvironment;
  let s: typeof import('../../src/services');
  const pwd = 'secret-123';
  const uids: Record<string, string> = {};

  async function as(email: string) {
    await s.authService.signOut();
    await s.authService.signIn(email, pwd);
  }

  beforeAll(async () => {
    env = await createEnv();
    await env.clearFirestore();
    await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/demo-mjs-move/accounts`, {
      method: 'DELETE',
    });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'appSettings', 'global'), {
        mjsAddress: MJS,
        fuelPricePerLiterCents: 200,
        weeksPerYear: 52,
        daysPerWeek: 5,
        vacationWeeks: 6,
        extraDaysOff: 2,
        workingDaysMode: 'COMPUTED',
        workingDaysManual: 228,
        rounding: 'FIVE_CENTS',
        includeParking: true,
        includeToll: true,
        updatedAt: new Date(),
        updatedBy: 'seed',
      });
    });
    s = await import('../../src/services');
    for (const [first, email] of [
      ['Dan', 'close.dan@mjs.test'],
      ['Alice', 'close.alice@mjs.test'],
      ['Bob', 'close.bob@mjs.test'],
    ] as const) {
      await s.authService.signUp({ firstName: first, lastName: 'Martin', email, password: pwd });
      await s.profileService.setHomeAddress(HOME);
    }
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const snap = await getDocs(collection(db, 'users'));
      for (const d of snap.docs) {
        uids[String(d.data().email).split('@')[0]!.replace('close.', '')] = d.id;
        await updateDoc(d.ref, { active: true, approvedAt: Timestamp.now() });
        await updateDoc(doc(db, 'publicProfiles', d.id), { active: true });
      }
    });
  });

  afterAll(async () => {
    await s?.authService.signOut();
    await env?.cleanup();
  });

  it('coefficient 0,5 + FIVE_CENTS : parts et paiements acceptés par les rules', async () => {
    const { rideService, bookingService, profileService, paymentService } = s;
    await as('close.dan@mjs.test');
    await profileService.updateVehicle({ label: 'Clio', consumptionLPer100: 6.5, maxPassengers: 4, annualParkingCostCents: 120000 });
    const [rideId] = await rideService.publishRides({
      departure: HOME,
      destination: MJS,
      destinationIsMjs: true,
      departureDates: [new Date(Date.now() + 86_400_000)],
      seatsTotal: 3,
      tollCents: 250,
      roadDistanceKm: 32,
      distanceSource: 'ROUTING',
    });
    for (const p of ['alice', 'bob']) {
      await as(`close.${p}@mjs.test`);
      await bookingService.requestSeat(rideId!);
    }
    // Coefficient 0,5 pour Bob (équivalent d'un point de RDV à mi-chemin), posé hors rules.
    await seed(env, async (db) => {
      await updateDoc(doc(db, 'bookings', `${rideId}_${uids.bob}`), { coefficient: 0.5 });
    });
    await as('close.dan@mjs.test');
    for (const p of [uids.alice!, uids.bob!]) await bookingService.acceptBooking(`${rideId}_${p}`);
    await rideService.completeRide(rideId!);

    const ride = (await rideService.getRide(rideId!))!;
    expect(ride.status).toBe('COMPLETED');
    expect(ride.snapshot.rounding).toBe('FIVE_CENTS');
    const cost = ride.snapshot.calculatedTripCostCents;
    const aliceShare = ride.finalShares![`${rideId}_${uids.alice}`]!;
    const bobShare = ride.finalShares![`${rideId}_${uids.bob}`]!;
    expect(aliceShare).toBe(applyMoneyRounding(cost / 2, 'FIVE_CENTS'));
    expect(bobShare).toBe(applyMoneyRounding((cost / 2) * 0.5, 'FIVE_CENTS'));
    expect(bobShare % 5).toBe(0);
    const page = await paymentService.listAsDriver({});
    expect(page.items.map((p) => p.amountCents).sort((a, b) => a - b)).toEqual([bobShare, aliceShare].sort((a, b) => a - b));
  });
});

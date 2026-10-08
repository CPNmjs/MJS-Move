/**
 * Test d'intégration bout-en-bout des services réels (src/services) contre les émulateurs Auth + Firestore,
 * avec les vraies Security Rules. Vérifie que les écritures des services sont acceptées par les règles.
 *
 * Nécessite l'émulateur Auth en plus de Firestore ; ignoré sinon. Lancement :
 *   npx firebase emulators:exec --only firestore,auth --project demo-mjs-move "vitest run --config vitest.rules.config.ts"
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { createEnv, HOME, MJS, seed } from './helpers';

const hasAuthEmulator = !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

vi.stubEnv('VITE_USE_EMULATORS', 'true');
if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  vi.stubEnv('VITE_EMULATOR_HOST', process.env.FIREBASE_AUTH_EMULATOR_HOST.split(':')[0] ?? '127.0.0.1');
}

describe.skipIf(!hasAuthEmulator)('services ↔ rules (intégration)', () => {
  let env: RulesTestEnvironment;
  let s: typeof import('../../src/services');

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
        rounding: 'CENT',
        includeParking: true,
        includeToll: true,
        updatedAt: new Date(),
        updatedBy: 'seed',
      });
    });
    s = await import('../../src/services');
  });

  afterAll(async () => {
    await s?.authService.signOut();
    await env?.cleanup();
  });

  const pwd = 'secret-123';
  const ids: Record<string, string> = {};

  async function as(email: string) {
    await s.authService.signOut();
    await s.authService.signIn(email, pwd);
  }

  it('parcours complet conducteur / passagers / paiements / admin', async () => {
    const { authService, profileService, rideService, bookingService, paymentService, adminService, settingsService } = s;

    // Inscriptions : comptes créés INACTIFS (validation ADMIN), profil/adresse éditables quand même.
    for (const [first, email] of [['Dan', 'dan@mjs.test'], ['Alice', 'alice@mjs.test'], ['Bob', 'bob@mjs.test']] as const) {
      await authService.signUp({ firstName: first, lastName: 'Test', email, password: pwd });
      await profileService.setHomeAddress(HOME);
      await profileService.updateProfile({ phone: '0600000000' });
    }

    // Compte en attente : session émise avec active=false, aucune lecture métier possible.
    await as('bob@mjs.test');
    const sessionUser = await new Promise<import('../../src/services').UserPrivate | null>((resolve) => {
      const unsub = authService.onSession((u) => {
        if (u) {
          unsub();
          resolve(u);
        }
      });
    });
    expect(sessionUser?.active).toBe(false);
    await expect(
      rideService.searchRides({ fromDate: new Date(), toDate: new Date(Date.now() + 86_400_000) }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(settingsService.getSettings()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Bootstrap du premier ADMIN (équivalent scripts/promote-admin.mjs)
    await env.withSecurityRulesDisabled(async (ctx) => {
      const { getDocs, collection, updateDoc, doc: d } = await import('firebase/firestore');
      const db = ctx.firestore() as unknown as import('firebase/firestore').Firestore;
      const snap = await getDocs(collection(db, 'users'));
      const dan = snap.docs.find((x) => x.data().email === 'dan@mjs.test')!;
      await updateDoc(dan.ref, { role: 'ADMIN', active: true });
      await updateDoc(d(db, 'publicProfiles', dan.id), { active: true });
    });

    // L'ADMIN valide les inscriptions en attente
    await as('dan@mjs.test');
    expect(await adminService.countPendingUsers()).toBe(2);
    const pending = await adminService.listPendingUsers();
    expect(pending.map((u) => u.email).sort()).toEqual(['alice@mjs.test', 'bob@mjs.test']);
    expect(pending.every((u) => u.approvedAt === null)).toBe(true);
    for (const u of pending) await adminService.setUserActive(u.id, true);
    expect(await adminService.countPendingUsers()).toBe(0);
    const names = await adminService.resolveDisplayNames([pending[0]!.id, pending[0]!.id, 'admin-script', '']);
    expect(Object.values(names)).toHaveLength(1);
    expect(names[pending[0]!.id]).toMatch(/^(Alice|Bob) T\.$/);

    // Conducteur
    await expect(
      rideService.publishRides({
        departure: HOME,
        destination: MJS,
        destinationIsMjs: true,
        departureDates: [new Date(Date.now() + 86_400_000)],
        seatsTotal: 1,
        tollCents: 250,
        roadDistanceKm: 32,
        distanceSource: 'ROUTING',
      }),
    ).rejects.toMatchObject({ code: 'MISSING_VEHICLE' });
    await profileService.updateVehicle({
      label: 'Clio',
      consumptionLPer100: 6.5,
      maxPassengers: 4,
      annualParkingCostCents: 120000,
    });
    const settings = await settingsService.getSettings();
    expect(settings.fuelPricePerLiterCents).toBe(200);
    const rideIds = await rideService.publishRides({
      departure: HOME,
      destination: MJS,
      destinationIsMjs: true,
      departureDates: [new Date(Date.now() + 86_400_000), new Date(Date.now() + 2 * 86_400_000)],
      seatsTotal: 1,
      tollCents: 250,
      roadDistanceKm: 32,
      distanceSource: 'ROUTING',
    });
    expect(rideIds).toHaveLength(2);
    const rideId = rideIds[0]!;
    ids.ride = rideId;
    await rideService.updateRideToll(rideId, 300);
    const ride = await rideService.getRide(rideId);
    expect(ride?.snapshot.tollUsedCents).toBe(300);
    expect(ride?.departure.label).toBe('Annemasse'); // départ domicile → commune seulement

    // Passagers
    await as('alice@mjs.test');
    const found = await rideService.searchRides({
      fromDate: new Date(),
      toDate: new Date(Date.now() + 7 * 86_400_000),
    });
    expect(found.length).toBe(2);
    expect(found[0]!.estimatedShareCents).toBeGreaterThan(0);
    await bookingService.requestSeat(rideId);
    await expect(bookingService.requestSeat(rideId)).rejects.toMatchObject({ code: 'ALREADY_REQUESTED' });
    const mine = await bookingService.listMyBookings({ upcoming: true });
    expect(mine).toHaveLength(1);

    await as('bob@mjs.test');
    await bookingService.requestSeat(rideId);

    // Décisions du conducteur
    await as('dan@mjs.test');
    expect(await bookingService.countPendingRequestsForMe()).toBe(2);
    const bookings = await bookingService.listBookingsForRide(rideId);
    expect(bookings).toHaveLength(2);
    const aliceBooking = bookings.find((b) => b.passengerName.startsWith('Alice'))!;
    const bobBooking = bookings.find((b) => b.passengerName.startsWith('Bob'))!;
    await bookingService.acceptBooking(aliceBooking.id);
    await expect(bookingService.acceptBooking(bobBooking.id)).rejects.toMatchObject({ code: 'RIDE_FULL' });

    // Passager annule puis redemande, conducteur ré-accepte
    await as('alice@mjs.test');
    await bookingService.cancelMyBooking(rideId);
    await bookingService.requestSeat(rideId);
    await as('dan@mjs.test');
    await bookingService.acceptBooking(aliceBooking.id);

    // Clôture (Bob reste PENDING → clôturé)
    await rideService.completeRide(rideId);
    const done = await rideService.getRide(rideId);
    expect(done?.status).toBe('COMPLETED');
    expect(Object.keys(done?.finalShares ?? {})).toEqual([aliceBooking.id]);
    const page = await paymentService.listAsDriver({});
    expect(page.items).toHaveLength(1);
    const totals = await paymentService.totalsAsDriver();
    expect(totals.pendingCents).toBe(done!.finalShares![aliceBooking.id]);

    // Le passager ne peut pas valider ; le conducteur oui
    await as('alice@mjs.test');
    const asPassenger = await paymentService.listAsPassenger({});
    expect(asPassenger.items).toHaveLength(1);
    await expect(paymentService.markReceived([aliceBooking.id])).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await as('dan@mjs.test');
    await paymentService.markReceived([aliceBooking.id]);
    const after = await paymentService.totalsAsDriver();
    expect(after.receivedCents).toBe(totals.pendingCents);
    expect(after.pendingCents).toBe(0);

    // Annulation du 2e trajet
    await rideService.cancelRide(rideIds[1]!);
    expect((await rideService.getRide(rideIds[1]!))?.status).toBe('CANCELLED');

    // Un simple USER n'a pas accès à l'administration
    await as('alice@mjs.test');
    await expect(adminService.dashboardStats()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(adminService.listPendingUsers()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('admin : dashboard, utilisateurs, audit', async () => {
    await s.authService.signOut();
    // Promotion du premier ADMIN (équivalent scripts/promote-admin.mjs)
    const users = await (async () => {
      let uid = '';
      await env.withSecurityRulesDisabled(async (ctx) => {
        const { getDocs, collection, updateDoc } = await import('firebase/firestore');
        const db = ctx.firestore() as unknown as import('firebase/firestore').Firestore;
        const snap = await getDocs(collection(db, 'users'));
        const dan = snap.docs.find((d) => d.data().email === 'dan@mjs.test')!;
        uid = dan.id;
        await updateDoc(dan.ref, { role: 'ADMIN' });
      });
      return uid;
    })();
    expect(users).not.toBe('');
    await as('dan@mjs.test');
    const stats = await s.adminService.dashboardStats();
    expect(stats.users).toBe(3);
    expect(stats.activeDrivers).toBe(1);
    expect(stats.bookings).toBe(1);
    expect(stats.fillRate).toBe(1);
    expect(stats.co2SavedKg).toBeGreaterThan(0);
    const list = await s.adminService.listUsers({});
    expect(list.items).toHaveLength(3);
    const bob = list.items.find((u) => u.email === 'bob@mjs.test')!;
    expect(bob.approvedAt).toBeInstanceOf(Date);
    await s.adminService.setUserActive(bob.id, false);
    // Désactivé ≠ en attente : n'apparaît pas dans la file de validation ; la réactivation conserve approvedAt.
    expect(await s.adminService.countPendingUsers()).toBe(0);
    expect(await s.adminService.listPendingUsers()).toHaveLength(0);
    await s.adminService.setUserActive(bob.id, true);
    const again = (await s.adminService.listUsers({})).items.find((u) => u.id === bob.id)!;
    expect(again.approvedAt?.getTime()).toBe(bob.approvedAt?.getTime());
    await s.adminService.setUserActive(bob.id, false);
    await s.settingsService.updateSettings({ fuelPricePerLiterCents: 189 });
    const logs = await s.adminService.listAuditLogs({});
    expect(logs.items.map((l) => l.action)).toEqual(
      expect.arrayContaining(['BOOKING_ACCEPTED', 'RIDE_COMPLETED', 'PAYMENT_RECEIVED', 'RIDE_CANCELLED', 'USER_UPDATED', 'SETTINGS_UPDATED']),
    );
    // Compte désactivé : la connexion réussit mais plus aucune lecture métier
    await s.authService.signOut();
    await s.authService.signIn('bob@mjs.test', pwd);
    await expect(s.rideService.getRide('nope')).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});

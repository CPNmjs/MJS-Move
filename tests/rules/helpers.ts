import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, Timestamp, type Firestore } from 'firebase/firestore';

export const PROJECT_ID = 'demo-mjs-move';

export async function createEnv(): Promise<RulesTestEnvironment> {
  const hostPort = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
  const [host = '127.0.0.1', port = '8080'] = hostPort.split(':');
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'),
      host,
      port: Number(port),
    },
  });
}

/** Firestore (API modulaire) authentifié comme `uid`. */
export function dbAs(env: RulesTestEnvironment, uid: string): Firestore {
  return env.authenticatedContext(uid, { email: `${uid}@mjs.test` }).firestore() as unknown as Firestore;
}

export function dbAnon(env: RulesTestEnvironment): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

/** Écrit des données en contournant les règles. */
export async function seed(env: RulesTestEnvironment, fn: (db: Firestore) => Promise<void>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

export const HOME = { label: '1 rue de la Gare 74100 Annemasse', city: 'Annemasse', postcode: '74100', location: { lat: 46.1934, lng: 6.2342 } };
export const MJS = { label: 'MJS, Genève', city: 'Genève', postcode: '1200', location: { lat: 46.2044, lng: 6.1432 } };

export function userData(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    firstName: uid.charAt(0).toUpperCase() + uid.slice(1),
    lastName: 'Test',
    email: `${uid}@mjs.test`,
    phone: null,
    homeAddress: HOME,
    role: 'USER',
    active: true,
    // Compte validé par défaut ; inactif sans approvedAt explicite = en attente (jamais validé).
    approvedAt: overrides.active === false ? null : Timestamp.now(),
    vehicle: { label: 'Clio', consumptionLPer100: 6.5, maxPassengers: 4, annualParkingCostCents: 120000 },
    lastTollCents: null,
    createdAt: Timestamp.now(),
    ...overrides,
  };
}

export async function seedUser(env: RulesTestEnvironment, uid: string, overrides: Record<string, unknown> = {}) {
  await seed(env, async (db) => {
    await setDoc(doc(db, 'users', uid), userData(uid, overrides));
    await setDoc(doc(db, 'publicProfiles', uid), {
      firstName: uid,
      lastName: 'Test',
      initials: 'XT',
      city: 'Annemasse',
      vehicleLabel: null,
      active: overrides.active === false ? false : true,
    });
  });
}

export function snapshotData(overrides: Record<string, unknown> = {}) {
  return {
    fuelPriceUsedCents: 200,
    workingDaysUsed: 228,
    annualParkingCostUsedCents: 120000,
    consumptionUsed: 6.5,
    roadDistanceKm: 32,
    tollUsedCents: 250,
    fuelCostCents: 416,
    parkingDailyCostCents: 526,
    calculatedTripCostCents: 1192,
    rounding: 'CENT',
    distanceSource: 'ROUTING',
    ...overrides,
  };
}

export const inOneDay = () => Timestamp.fromMillis(Date.now() + 24 * 3600_000);

/** Données d'un nouveau trajet valide (createdAt = serverTimestamp, à utiliser côté client). */
export function newRideData(driverId: string, overrides: Record<string, unknown> = {}) {
  return {
    driverId,
    driverName: 'Driver T.',
    driverInitials: 'DT',
    vehicleLabel: 'Clio',
    departure: { label: 'Annemasse', city: 'Annemasse', location: { lat: 46.193, lng: 6.234 } },
    destination: { ...MJS, isMjs: true },
    departureAt: inOneDay(),
    dayKey: '2030-01-01',
    seatsTotal: 3,
    seatsTaken: 0,
    pendingCount: 0,
    snapshot: snapshotData(),
    status: 'OPEN',
    recurrenceGroupId: null,
    finalShares: null,
    createdAt: serverTimestamp(),
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

/** Trajet déjà en base (seed). */
export async function seedRide(
  env: RulesTestEnvironment,
  rideId: string,
  driverId: string,
  overrides: Record<string, unknown> = {},
) {
  await seed(env, async (db) => {
    await setDoc(doc(db, 'rides', rideId), newRideData(driverId, { createdAt: Timestamp.now(), ...overrides }));
  });
}

export function newBookingData(rideId: string, driverId: string, passengerId: string, departureAt: Timestamp, overrides: Record<string, unknown> = {}) {
  return {
    rideId,
    driverId,
    passengerId,
    passengerName: `${passengerId} Test`,
    passengerInitials: 'PT',
    passengerCity: 'Annemasse',
    distanceToDepartureKm: 0.8,
    coefficient: 1,
    status: 'PENDING',
    createdAt: serverTimestamp(),
    decidedAt: null,
    rideDepartureAt: departureAt,
    ...overrides,
  };
}

export async function seedBooking(
  env: RulesTestEnvironment,
  rideId: string,
  driverId: string,
  passengerId: string,
  departureAt: Timestamp,
  overrides: Record<string, unknown> = {},
) {
  await seed(env, async (db) => {
    await setDoc(
      doc(db, 'bookings', `${rideId}_${passengerId}`),
      newBookingData(rideId, driverId, passengerId, departureAt, { createdAt: Timestamp.now(), ...overrides }),
    );
  });
}

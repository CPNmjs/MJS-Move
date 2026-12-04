/**
 * Intégrité financière : attaques par écriture directe via le SDK (hors UI).
 * [securite-compteurs] [securite-snapshot] [securite-domicile] [securite-annulation] dans firestore.rules.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';
import {
  createEnv,
  dbAs,
  HOME,
  inOneDay,
  MJS,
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

const settings = {
  fuelPricePerLiterCents: 200,
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'COMPUTED',
  workingDaysManual: null,
  rounding: 'CENT',
  includeParking: true,
  includeToll: true,
  maxAnnualParkingCostCents: null,
};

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
});

describe('[securite-compteurs] compteurs du trajet liés à une décision réelle', () => {
  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 3, pendingCount: 1 });
    for (const p of ['alice', 'bob', 'carol']) await seedBooking(env, 'r1', 'driver', p, DEP, { status: 'CONFIRMED' });
  });

  it('le conducteur ne peut pas baisser seatsTaken seul (fraude au diviseur de clôture)', async () => {
    const ref = doc(dbAs(env, 'driver'), 'rides', 'r1');
    await assertFails(updateDoc(ref, { seatsTaken: 1 }));
    await assertFails(updateDoc(ref, { seatsTaken: 1, lastDecisionId: 'r1_alice' }));
    await assertFails(updateDoc(ref, { pendingCount: 0 }));
  });

  it('ni en citant une réservation non modifiée dans le batch', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.update(doc(db, 'rides', 'r1'), { seatsTaken: 2, lastDecisionId: 'r1_alice' });
    await assertFails(batch.commit());
  });

  it('ni avec des deltas qui ne correspondent pas à la transition', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', 'r1_alice'), { status: 'REJECTED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', 'r1'), { seatsTaken: 0, lastDecisionId: 'r1_alice' }); // -3 au lieu de -1
    await assertFails(batch.commit());
  });

  it('retrait d’un passager confirmé cohérent : accepté', async () => {
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', 'r1_alice'), { status: 'REJECTED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', 'r1'), { seatsTaken: 2, lastDecisionId: 'r1_alice' });
    await assertSucceeds(batch.commit());
  });

  it('ni en citant la réservation d’un autre trajet', async () => {
    await seedRide(env, 'r2', 'driver', { departureAt: DEP, pendingCount: 1 });
    await seedBooking(env, 'r2', 'driver', 'alice', DEP);
    const db = dbAs(env, 'driver');
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', 'r2_alice'), { status: 'REJECTED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', 'r2'), { pendingCount: 0, lastDecisionId: 'r2_alice' });
    batch.update(doc(db, 'rides', 'r1'), { seatsTaken: 2, lastDecisionId: 'r2_alice' });
    await assertFails(batch.commit());
  });
});

describe('[securite-snapshot] coût du trajet vérifiable', () => {
  beforeEach(async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'appSettings', 'global'), { ...settings, updatedAt: new Date(), updatedBy: 'seed' });
    });
  });

  const publish = (snapshot: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    setDoc(doc(dbAs(env, 'driver'), 'rides', 'n1'), newRideData('driver', { departureAt: DEP, snapshot, ...extra }));

  it('snapshot conforme aux paramètres : accepté', async () => {
    await assertSucceeds(publish(snapshotData()));
  });

  it('prix du carburant différent des paramètres admin : refusé', async () => {
    await assertFails(publish(snapshotData({ fuelPriceUsedCents: 400, fuelCostCents: 832, calculatedTripCostCents: 1608 })));
  });

  it('coût carburant incohérent avec distance × consommation × prix : refusé', async () => {
    await assertFails(publish(snapshotData({ fuelCostCents: 5000, calculatedTripCostCents: 5776 })));
  });

  it('consommation ou péage absurdes : refusés', async () => {
    await assertFails(
      publish(snapshotData({ consumptionUsed: 60, fuelCostCents: 3840, calculatedTripCostCents: 4616 })),
    );
    await assertFails(publish(snapshotData({ tollUsedCents: 50000, calculatedTripCostCents: 50942 })));
  });

  it('distance routière sans rapport avec le trajet : refusée', async () => {
    // Annemasse → MJS ≈ 7 km à vol d'oiseau ; 300 km déclarés
    await assertFails(publish(snapshotData({ roadDistanceKm: 300, fuelCostCents: 3900, calculatedTripCostCents: 4676 })));
  });

  it('péage déclaré alors que l’admin l’a exclu : refusé', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'appSettings', 'global'), { ...settings, includeToll: false, updatedAt: new Date(), updatedBy: 'seed' });
    });
    await assertFails(publish(snapshotData()));
    await assertSucceeds(publish(snapshotData({ tollUsedCents: 0, calculatedTripCostCents: 942 })));
  });

  it('péage non modifiable dès qu’un passager est confirmé', async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, seatsTaken: 1 });
    const bigger = snapshotData({ tollUsedCents: 900, calculatedTripCostCents: 416 + 526 + 900 });
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r1'), { snapshot: bigger }));
    await seedRide(env, 'r2', 'driver', { departureAt: DEP });
    await assertSucceeds(updateDoc(doc(dbAs(env, 'driver'), 'rides', 'r2'), { snapshot: bigger }));
  });
});

describe('[securite-domicile] faux domicile le temps de réserver', () => {
  const requestSeat = (db: Firestore, coefficient: number) => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings', 'r1_alice'), newBookingData('r1', 'driver', 'alice', DEP, { coefficient }));
    batch.update(doc(db, 'rides', 'r1'), { pendingCount: 1 });
    return batch.commit();
  };
  const nearMjs = { ...HOME, label: 'à côté de MJS', location: MJS.location };

  beforeEach(async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP });
  });

  it('changer de domicile exige un horodatage serveur', async () => {
    const ref = doc(dbAs(env, 'alice'), 'users', 'alice');
    await assertFails(updateDoc(ref, { homeAddress: nearMjs }));
    await assertFails(updateDoc(ref, { homeAddress: nearMjs, homeAddressUpdatedAt: Timestamp.fromMillis(0) }));
    await assertSucceeds(updateDoc(ref, { homeAddress: nearMjs, homeAddressUpdatedAt: serverTimestamp() }));
  });

  it('domicile effaçable : non ; horodatage modifiable seul : non', async () => {
    const ref = doc(dbAs(env, 'alice'), 'users', 'alice');
    await assertFails(updateDoc(ref, { homeAddress: null }));
    await assertFails(updateDoc(ref, { homeAddressUpdatedAt: serverTimestamp() }));
  });

  it('réservation sur la base d’un domicile changé il y a moins de 24 h : refusée', async () => {
    const db = dbAs(env, 'alice');
    await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { homeAddress: nearMjs, homeAddressUpdatedAt: serverTimestamp() }));
    await assertFails(requestSeat(db, 0));
  });

  it('domicile changé il y a plus de 24 h : réservation acceptée', async () => {
    await seedUser(env, 'alice', { homeAddressUpdatedAt: Timestamp.fromMillis(Date.now() - 25 * 3600_000) });
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), 1));
  });
});

describe('[securite-annulation] pas d’annulation après le départ', () => {
  const cancel = (db: Firestore, rideId: string) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', `${rideId}_alice`), { status: 'CANCELLED', decidedAt: serverTimestamp() });
    batch.update(doc(db, 'rides', rideId), { seatsTaken: 0 });
    return batch.commit();
  };

  it('place confirmée, trajet passé : annulation refusée', async () => {
    const past = Timestamp.fromMillis(Date.now() - 3600_000);
    await seedRide(env, 'past', 'driver', { departureAt: past, seatsTaken: 1 });
    await seedBooking(env, 'past', 'driver', 'alice', past, { status: 'CONFIRMED' });
    await assertFails(cancel(dbAs(env, 'alice'), 'past'));
  });

  it('place confirmée, trajet à venir : annulation acceptée', async () => {
    await seedRide(env, 'future', 'driver', { departureAt: DEP, seatsTaken: 1 });
    await seedBooking(env, 'future', 'driver', 'alice', DEP, { status: 'CONFIRMED' });
    await assertSucceeds(cancel(dbAs(env, 'alice'), 'future'));
  });
});

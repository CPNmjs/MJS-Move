/**
 * [parking-cap] Plafond anti-fraude du coût annuel de parking (appSettings/global.maxAnnualParkingCostCents).
 * Un conducteur ne peut pas publier un snapshot dont le parking dépasse le plafond fixé par un ADMIN.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteField, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { createEnv, dbAs, MJS, newRideData, seed, seedRide, seedUser, snapshotData } from './helpers';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await seedUser(env, 'driver');
  await seedUser(env, 'admin', { role: 'ADMIN' });
});

/** Paramètres de référence : 52 × 5 − (6 × 5 + 2) = 228 jours travaillés. */
const settings = {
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
};

async function seedSettings(extra: Record<string, unknown> = {}) {
  await seed(env, async (db) => {
    await setDoc(doc(db, 'appSettings', 'global'), { ...settings, ...extra, updatedAt: new Date(), updatedBy: 'seed' });
  });
}

/** Snapshot cohérent pour un parking annuel retenu `annual` (part journalière = annual / days arrondie). */
function parkingSnapshot(annual: number, days = 228, extra: Record<string, unknown> = {}) {
  const daily = Math.round(annual / days);
  return snapshotData({
    workingDaysUsed: days,
    annualParkingCostUsedCents: annual,
    parkingDailyCostCents: daily,
    calculatedTripCostCents: 416 + daily + 250,
    ...extra,
  });
}

const publish = (snapshot: Record<string, unknown>) =>
  setDoc(doc(dbAs(env, 'driver'), 'rides', `r${Math.random().toString(36).slice(2, 10)}`), newRideData('driver', { snapshot }));

describe('publication d’un trajet et plafond du parking', () => {
  it('au-dessus du plafond : refusée (coût annuel retenu > plafond)', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    await assertFails(publish(parkingSnapshot(5_000_000)));
    await assertFails(publish(parkingSnapshot(240001)));
  });

  it('au plafond : acceptée (avec parkingCapApplied)', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    // 240 000 / 228 = 1052,63 → 1053 (arrondi au centime) ≤ ceil = 1053
    await assertSucceeds(publish(parkingSnapshot(240000, 228, { parkingCapApplied: true })));
    await assertSucceeds(publish(parkingSnapshot(120000, 228, { parkingCapApplied: false })));
  });

  it('part journalière gonflée (annuel déclaré sous le plafond) : refusée', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    const snap = parkingSnapshot(240000);
    await assertFails(publish({ ...snap, parkingDailyCostCents: 1054, calculatedTripCostCents: 416 + 1054 + 250 }));
  });

  it('jours travaillés artificiellement bas : refusé (comparaison aux paramètres courants)', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    // 240 000 / 10 = 24 000 ≤ plafond ÷ workingDaysUsed, mais > plafond ÷ 228 jours de référence
    await assertFails(publish(parkingSnapshot(240000, 10)));
  });

  it('plafond à 0 : seul un parking nul est accepté', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 0 });
    await assertFails(publish(parkingSnapshot(120000)));
    await assertSucceeds(publish(parkingSnapshot(0, 228, { parkingCapApplied: true })));
  });

  it('sans plafond (null ou champ absent) : acceptée', async () => {
    await seedSettings({ maxAnnualParkingCostCents: null });
    await assertSucceeds(publish(parkingSnapshot(5_000_000)));
    await seedSettings();
    await assertSucceeds(publish(parkingSnapshot(5_000_000)));
  });

  it('coût annuel retenu négatif : refusé', async () => {
    await seedSettings();
    await assertFails(publish(snapshotData({ annualParkingCostUsedCents: -1 })));
  });

  it('parkingCapApplied doit être un booléen', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    await assertFails(publish(parkingSnapshot(120000, 228, { parkingCapApplied: 'oui' })));
  });

  it('publication récurrente en batch (plusieurs trajets) : vérifiée pour chacun', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    const db = dbAs(env, 'driver');
    const ok = writeBatch(db);
    for (let i = 0; i < 5; i++) ok.set(doc(db, 'rides', `ok${i}`), newRideData('driver', { snapshot: parkingSnapshot(240000) }));
    await assertSucceeds(ok.commit());
    const ko = writeBatch(db);
    ko.set(doc(db, 'rides', 'ko0'), newRideData('driver', { snapshot: parkingSnapshot(240000) }));
    ko.set(doc(db, 'rides', 'ko1'), newRideData('driver', { snapshot: parkingSnapshot(300000) }));
    await assertFails(ko.commit());
  });
});

describe('mise à jour du péage d’un trajet publié', () => {
  it('snapshot figé : un plafond abaissé après publication ne bloque pas la modification du péage', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 50000 });
    // Trajet ancien : sans champ parkingCapApplied, parking 1 200 CHF/an > nouveau plafond.
    await seedRide(env, 'old', 'driver');
    const ref = doc(dbAs(env, 'driver'), 'rides', 'old');
    // Le client matérialise parkingCapApplied: false (toRide) : autorisé.
    await assertSucceeds(
      updateDoc(ref, { snapshot: snapshotData({ tollUsedCents: 500, calculatedTripCostCents: 416 + 526 + 500, parkingCapApplied: false }) }),
    );
  });

  it('impossible de modifier les champs parking ou de basculer parkingCapApplied', async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
    await seedRide(env, 'r1', 'driver', { snapshot: parkingSnapshot(120000, 228, { parkingCapApplied: false }) });
    const ref = doc(dbAs(env, 'driver'), 'rides', 'r1');
    const snap = parkingSnapshot(120000, 228, { parkingCapApplied: false });
    await assertFails(updateDoc(ref, { snapshot: { ...snap, parkingCapApplied: true } }));
    await assertFails(
      updateDoc(ref, { snapshot: { ...snap, annualParkingCostUsedCents: 130000 } }),
    );
  });
});

describe('appSettings.maxAnnualParkingCostCents', () => {
  beforeEach(async () => {
    await seedSettings({ maxAnnualParkingCostCents: 240000 });
  });
  const update = (uid: string, value: unknown) =>
    updateDoc(doc(dbAs(env, uid), 'appSettings', 'global'), {
      maxAnnualParkingCostCents: value,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });

  it('un non-admin ne peut pas modifier le plafond', async () => {
    await assertFails(update('driver', 9_999_999));
    await assertFails(update('driver', null));
  });

  it('un admin peut fixer, modifier ou retirer le plafond', async () => {
    await assertSucceeds(update('admin', 300000));
    await assertSucceeds(update('admin', 0));
    await assertSucceeds(update('admin', null));
    await assertSucceeds(
      updateDoc(doc(dbAs(env, 'admin'), 'appSettings', 'global'), {
        maxAnnualParkingCostCents: deleteField(),
        updatedAt: serverTimestamp(),
        updatedBy: 'admin',
      }),
    );
  });

  it('type validé : entier ≥ 0 ou null', async () => {
    await assertFails(update('admin', -1));
    await assertFails(update('admin', 1200.5));
    await assertFails(update('admin', '240000'));
    await assertFails(update('admin', true));
  });
});

import { describe, expect, it } from 'vitest';
import type { AppSettings, VehicleProfile } from '../types';
import { buildRideSnapshot, getSnapshotWarnings, withUpdatedToll, type RideSnapshotInput } from './index';
import { settingsFixture } from './testFixtures';

const vehicle: VehicleProfile = {
  label: 'Clio',
  consumptionLPer100: 6.5,
  maxPassengers: 3,
  annualParkingCostCents: 120_000,
};

function input(overrides: Partial<RideSnapshotInput> = {}): RideSnapshotInput {
  return {
    settings: settingsFixture,
    vehicle,
    roadDistanceKm: 32,
    distanceSource: 'ROUTING',
    tollCents: 250,
    ...overrides,
  };
}

describe('buildRideSnapshot (§18)', () => {
  it('exemple complet de la spécification', () => {
    expect(buildRideSnapshot(input())).toEqual({
      fuelPriceUsedCents: 200,
      workingDaysUsed: 228,
      annualParkingCostUsedCents: 120_000,
      consumptionUsed: 6.5,
      roadDistanceKm: 32,
      tollUsedCents: 250,
      fuelCostCents: 416,
      parkingDailyCostCents: 526,
      calculatedTripCostCents: 1192,
      rounding: 'CENT',
      distanceSource: 'ROUTING',
    });
  });

  it('est immuable (gelé)', () => {
    const snap = buildRideSnapshot(input());
    expect(Object.isFrozen(snap)).toBe(true);
    expect(() => {
      (snap as { calculatedTripCostCents: number }).calculatedTripCostCents = 0;
    }).toThrow(TypeError);
  });

  it('un changement ultérieur des paramètres admin ne modifie pas le snapshot', () => {
    const settings: AppSettings = { ...settingsFixture };
    const v = { ...vehicle };
    const snap = buildRideSnapshot(input({ settings, vehicle: v }));
    settings.fuelPricePerLiterCents = 999;
    settings.workingDaysManual = 1;
    settings.rounding = 'FIFTY_CENTS';
    v.consumptionLPer100 = 20;
    expect(snap.fuelPriceUsedCents).toBe(200);
    expect(snap.calculatedTripCostCents).toBe(1192);
    expect(snap.rounding).toBe('CENT');
    expect(snap.consumptionUsed).toBe(6.5);
  });

  it('mode MANUAL des jours travaillés', () => {
    const snap = buildRideSnapshot(
      input({ settings: { ...settingsFixture, workingDaysMode: 'MANUAL', workingDaysManual: 200 } }),
    );
    expect(snap.workingDaysUsed).toBe(200);
    expect(snap.parkingDailyCostCents).toBe(600);
  });

  it('consommation manquante → carburant 0', () => {
    const snap = buildRideSnapshot(input({ vehicle: { ...vehicle, consumptionLPer100: null } }));
    expect(snap.consumptionUsed).toBe(0);
    expect(snap.fuelCostCents).toBe(0);
    expect(snap.calculatedTripCostCents).toBe(526 + 250);
  });

  it('parking manquant → 0', () => {
    const snap = buildRideSnapshot(input({ vehicle: { ...vehicle, annualParkingCostCents: null } }));
    expect(snap.annualParkingCostUsedCents).toBe(0);
    expect(snap.parkingDailyCostCents).toBe(0);
    expect(snap.calculatedTripCostCents).toBe(416 + 250);
  });

  it('jours travaillés à 0 → pas de division par zéro', () => {
    const snap = buildRideSnapshot(
      input({ settings: { ...settingsFixture, workingDaysMode: 'MANUAL', workingDaysManual: 0 } }),
    );
    expect(snap.parkingDailyCostCents).toBe(0);
    expect(Number.isFinite(snap.calculatedTripCostCents)).toBe(true);
  });

  it('parking / péage désactivés par l’admin → montants appliqués à 0', () => {
    const snap = buildRideSnapshot(
      input({ settings: { ...settingsFixture, includeParking: false, includeToll: false } }),
    );
    expect(snap.annualParkingCostUsedCents).toBe(120_000);
    expect(snap.parkingDailyCostCents).toBe(0);
    expect(snap.tollUsedCents).toBe(0);
    expect(snap.calculatedTripCostCents).toBe(416);
  });

  it('invariant total = carburant + parking + péage', () => {
    for (const km of [0, 5.3, 32.4, 120]) {
      for (const toll of [0, 250, 1234]) {
        const s = buildRideSnapshot(input({ roadDistanceKm: km, tollCents: toll }));
        expect(s.calculatedTripCostCents).toBe(s.fuelCostCents + s.parkingDailyCostCents + s.tollUsedCents);
        expect(Number.isInteger(s.calculatedTripCostCents)).toBe(true);
      }
    }
  });

  it('conserve la source de distance', () => {
    expect(buildRideSnapshot(input({ distanceSource: 'ESTIMATED' })).distanceSource).toBe('ESTIMATED');
  });

  it('valeurs négatives / invalides ramenées à 0', () => {
    const snap = buildRideSnapshot(input({ roadDistanceKm: -10, tollCents: Number.NaN }));
    expect(snap.roadDistanceKm).toBe(0);
    expect(snap.tollUsedCents).toBe(0);
    expect(snap.calculatedTripCostCents).toBe(526);
  });
});

describe('getSnapshotWarnings', () => {
  it('aucun avertissement si complet', () => {
    expect(getSnapshotWarnings(input())).toEqual([]);
  });

  it('consommation et parking manquants', () => {
    expect(
      getSnapshotWarnings(input({ vehicle: { ...vehicle, consumptionLPer100: null, annualParkingCostCents: null } })),
    ).toEqual(['CONSUMPTION_MISSING', 'PARKING_MISSING']);
  });

  it('parking manquant ignoré si le parking est désactivé', () => {
    expect(
      getSnapshotWarnings(
        input({
          settings: { ...settingsFixture, includeParking: false },
          vehicle: { ...vehicle, annualParkingCostCents: null },
        }),
      ),
    ).toEqual([]);
  });
});

describe('withUpdatedToll', () => {
  it('recalcule le total sans modifier l’original', () => {
    const snap = buildRideSnapshot(input());
    const updated = withUpdatedToll(snap, 500);
    expect(updated.tollUsedCents).toBe(500);
    expect(updated.calculatedTripCostCents).toBe(416 + 526 + 500);
    expect(snap.tollUsedCents).toBe(250);
    expect(snap.calculatedTripCostCents).toBe(1192);
    expect(Object.isFrozen(updated)).toBe(true);
  });

  it('péage négatif → 0', () => {
    expect(withUpdatedToll(buildRideSnapshot(input()), -100).calculatedTripCostCents).toBe(942);
  });
});

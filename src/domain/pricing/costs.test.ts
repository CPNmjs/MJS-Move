import { describe, expect, it } from 'vitest';
import {
  calculateFuelCost,
  calculateParkingDailyCost,
  calculateTripCost,
  computeWorkingDays,
  type WorkingDaysSettings,
} from './index';

const defaultDays: WorkingDaysSettings = {
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'COMPUTED',
  workingDaysManual: 228,
};

describe('calculateFuelCost (§14)', () => {
  it('32 km × 6,5 L/100 × 2 CHF/L = 4,16 CHF', () => {
    expect(calculateFuelCost(32, 6.5, 200)).toBe(416);
  });

  it('arrondit au centime (demi vers le haut)', () => {
    // 32.4 × 6.5 × 200 / 100 = 421.2
    expect(calculateFuelCost(32.4, 6.5, 200)).toBe(421);
    // 1 × 5 × 199 / 100 = 9.95 → 10
    expect(calculateFuelCost(1, 5, 199)).toBe(10);
  });

  it('renvoie un entier', () => {
    expect(Number.isInteger(calculateFuelCost(17.3, 5.7, 187))).toBe(true);
  });

  it('consommation manquante / nulle / négative → 0', () => {
    expect(calculateFuelCost(32, 0, 200)).toBe(0);
    expect(calculateFuelCost(32, -5, 200)).toBe(0);
    expect(calculateFuelCost(32, Number.NaN, 200)).toBe(0);
    expect(calculateFuelCost(32, null as unknown as number, 200)).toBe(0);
  });

  it('distance ou prix invalides → 0', () => {
    expect(calculateFuelCost(0, 6.5, 200)).toBe(0);
    expect(calculateFuelCost(Number.POSITIVE_INFINITY, 6.5, 200)).toBe(0);
    expect(calculateFuelCost(32, 6.5, 0)).toBe(0);
  });
});

describe('computeWorkingDays (§12)', () => {
  it('52×5 − (6×5+2) = 228', () => {
    expect(computeWorkingDays(defaultDays)).toBe(228);
  });

  it('mode MANUAL : valeur saisie', () => {
    expect(computeWorkingDays({ ...defaultDays, workingDaysMode: 'MANUAL', workingDaysManual: 210 })).toBe(210);
  });

  it('mode MANUAL invalide → 0', () => {
    expect(computeWorkingDays({ ...defaultDays, workingDaysMode: 'MANUAL', workingDaysManual: -3 })).toBe(0);
  });

  it('jamais négatif', () => {
    expect(computeWorkingDays({ ...defaultDays, vacationWeeks: 60 })).toBe(0);
  });

  it('autres paramètres', () => {
    expect(computeWorkingDays({ ...defaultDays, daysPerWeek: 4, vacationWeeks: 5, extraDaysOff: 0 })).toBe(188);
  });
});

describe('calculateParkingDailyCost (§13)', () => {
  it('1200 CHF / 228 = 5,26 CHF/jour', () => {
    expect(calculateParkingDailyCost(120_000, 228)).toBe(526);
  });

  it('avec le nombre de jours calculé', () => {
    expect(calculateParkingDailyCost(120_000, computeWorkingDays(defaultDays))).toBe(526);
  });

  it('division par zéro → 0', () => {
    expect(calculateParkingDailyCost(120_000, 0)).toBe(0);
    expect(calculateParkingDailyCost(120_000, -1)).toBe(0);
    expect(calculateParkingDailyCost(120_000, Number.NaN)).toBe(0);
  });

  it('parking manquant → 0', () => {
    expect(calculateParkingDailyCost(0, 228)).toBe(0);
    expect(calculateParkingDailyCost(null as unknown as number, 228)).toBe(0);
  });
});

describe('calculateTripCost (§17)', () => {
  const base = { fuelCostCents: 416, parkingDailyCostCents: 526, tollCents: 250, includeParking: true, includeToll: true };

  it('4,16 + 5,26 + 2,50 = 11,92 CHF', () => {
    expect(calculateTripCost(base)).toBe(1192);
  });

  it('parking désactivé', () => {
    expect(calculateTripCost({ ...base, includeParking: false })).toBe(666);
  });

  it('péage désactivé', () => {
    expect(calculateTripCost({ ...base, includeToll: false })).toBe(942);
  });

  it('tout désactivé → carburant seul', () => {
    expect(calculateTripCost({ ...base, includeParking: false, includeToll: false })).toBe(416);
  });

  it('valeurs négatives ignorées', () => {
    expect(calculateTripCost({ ...base, tollCents: -100 })).toBe(942);
  });
});

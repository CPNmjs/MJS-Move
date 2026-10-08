import { describe, expect, it } from 'vitest';
import {
  calculatePassengerCoefficient,
  calculatePassengerShare,
  computeFinalShares,
  estimateShareForNewPassenger,
} from './index';
import { makeBooking, makeRide, makeSnapshot } from './testFixtures';

describe('calculatePassengerCoefficient (§20)', () => {
  it('ratio simple', () => {
    expect(calculatePassengerCoefficient(10, 20)).toBe(0.5);
    expect(calculatePassengerCoefficient(20, 20)).toBe(1);
  });

  it('borné à 1 si le passager est plus loin que le conducteur', () => {
    expect(calculatePassengerCoefficient(30, 20)).toBe(1);
  });

  it('borné à 0', () => {
    expect(calculatePassengerCoefficient(-5, 20)).toBe(0);
    expect(calculatePassengerCoefficient(0, 20)).toBe(0);
  });

  it('distance conducteur ≤ 0 → 0 (division par zéro)', () => {
    expect(calculatePassengerCoefficient(10, 0)).toBe(0);
    expect(calculatePassengerCoefficient(10, -1)).toBe(0);
  });

  it('entrées non finies → 0', () => {
    expect(calculatePassengerCoefficient(Number.NaN, 20)).toBe(0);
    expect(calculatePassengerCoefficient(10, Number.NaN)).toBe(0);
    expect(calculatePassengerCoefficient(10, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('calculatePassengerShare (§19)', () => {
  it('12 CHF / 3 passagers = 4 CHF', () => {
    expect(calculatePassengerShare(1200, 3, 1, 'CENT')).toBe(400);
  });

  it('× coefficient 0,5 = 2 CHF', () => {
    expect(calculatePassengerShare(1200, 3, 0.5, 'CENT')).toBe(200);
  });

  it('le conducteur n’est pas inclus dans la division', () => {
    expect(calculatePassengerShare(1192, 1, 1, 'CENT')).toBe(1192);
    expect(calculatePassengerShare(1192, 2, 1, 'CENT')).toBe(596);
  });

  it('aucun passager → 0 (pas de division par zéro)', () => {
    expect(calculatePassengerShare(1200, 0, 1, 'CENT')).toBe(0);
    expect(calculatePassengerShare(1200, -2, 1, 'CENT')).toBe(0);
    expect(calculatePassengerShare(1200, Number.NaN, 1, 'CENT')).toBe(0);
  });

  it('coefficient borné [0,1]', () => {
    expect(calculatePassengerShare(1200, 3, 2, 'CENT')).toBe(400);
    expect(calculatePassengerShare(1200, 3, -1, 'CENT')).toBe(0);
    expect(calculatePassengerShare(1200, 3, Number.NaN, 'CENT')).toBe(0);
  });

  it('applique la règle d’arrondi', () => {
    // 1192 / 3 = 397.33
    expect(calculatePassengerShare(1192, 3, 1, 'CENT')).toBe(397);
    expect(calculatePassengerShare(1192, 3, 1, 'TEN_CENTS')).toBe(400);
    expect(calculatePassengerShare(1192, 3, 1, 'FIFTY_CENTS')).toBe(400);
    // 1192 / 3 × 0.6 = 238.4
    expect(calculatePassengerShare(1192, 3, 0.6, 'CENT')).toBe(238);
    expect(calculatePassengerShare(1192, 3, 0.6, 'TEN_CENTS')).toBe(240);
    expect(calculatePassengerShare(1192, 3, 0.6, 'FIFTY_CENTS')).toBe(250);
  });

  it('FIVE_CENTS : arrondi suisse aux 5 centimes', () => {
    expect(calculatePassengerShare(1192, 1, 1, 'FIVE_CENTS')).toBe(1190);
    expect(calculatePassengerShare(1192, 2, 1, 'FIVE_CENTS')).toBe(595); // 596 → 595
    expect(calculatePassengerShare(1192, 3, 1, 'FIVE_CENTS')).toBe(395); // 397.33 → 395
    expect(calculatePassengerShare(1192, 3, 0.6, 'FIVE_CENTS')).toBe(240); // 238.4 → 240
  });

  it('coût nul → 0', () => {
    expect(calculatePassengerShare(0, 3, 1, 'CENT')).toBe(0);
  });
});

describe('estimateShareForNewPassenger (§22)', () => {
  it('compte seatsTaken + 1 passagers', () => {
    expect(estimateShareForNewPassenger(makeRide({ seatsTaken: 0 }), 1)).toBe(1192);
    expect(estimateShareForNewPassenger(makeRide({ seatsTaken: 1 }), 1)).toBe(596);
    expect(estimateShareForNewPassenger(makeRide({ seatsTaken: 2 }), 0.5)).toBe(199); // 397.33 × 0.5 = 198.67
  });

  it('utilise la règle d’arrondi du snapshot', () => {
    const ride = makeRide({ seatsTaken: 2, snapshot: makeSnapshot({ rounding: 'FIFTY_CENTS' }) });
    expect(estimateShareForNewPassenger(ride, 1)).toBe(400);
  });

  it('la participation diminue quand des passagers rejoignent', () => {
    const shares = [0, 1, 2].map((n) => estimateShareForNewPassenger(makeRide({ seatsTaken: n }), 1));
    expect(shares[0]).toBeGreaterThan(shares[1] ?? 0);
    expect(shares[1]).toBeGreaterThan(shares[2] ?? 0);
  });
});

describe('computeFinalShares (§22)', () => {
  const ride = makeRide({ snapshot: makeSnapshot({ calculatedTripCostCents: 1200 }) });

  it('3 confirmés, coefficients variés', () => {
    const shares = computeFinalShares(ride, [
      makeBooking('a', { coefficient: 1 }),
      makeBooking('b', { coefficient: 0.5 }),
      makeBooking('c', { coefficient: 0.25 }),
    ]);
    expect(shares).toEqual({ a: 400, b: 200, c: 100 });
  });

  it('ne compte que les CONFIRMED', () => {
    const shares = computeFinalShares(ride, [
      makeBooking('a'),
      makeBooking('b'),
      makeBooking('p', { status: 'PENDING' }),
      makeBooking('r', { status: 'REJECTED' }),
      makeBooking('x', { status: 'CANCELLED' }),
    ]);
    expect(shares).toEqual({ a: 600, b: 600 });
  });

  it('aucun confirmé → objet vide', () => {
    expect(computeFinalShares(ride, [])).toEqual({});
    expect(computeFinalShares(ride, [makeBooking('p', { status: 'PENDING' })])).toEqual({});
  });

  it('ignore les doublons d’identifiant', () => {
    expect(computeFinalShares(ride, [makeBooking('a'), makeBooking('a'), makeBooking('b')])).toEqual({
      a: 600,
      b: 600,
    });
  });

  it('arrondi individuel : la somme peut différer du total de quelques centimes', () => {
    const r = makeRide({ snapshot: makeSnapshot({ calculatedTripCostCents: 1000 }) });
    const shares = computeFinalShares(r, [makeBooking('a'), makeBooking('b'), makeBooking('c')]);
    expect(shares).toEqual({ a: 333, b: 333, c: 333 });
    const total = Object.values(shares).reduce((s, v) => s + v, 0);
    expect(Math.abs(total - 1000)).toBeLessThanOrEqual(3);
  });

  it('chaque part est un entier et la somme ne dépasse le total que de l’arrondi', () => {
    const r = makeRide({ snapshot: makeSnapshot({ calculatedTripCostCents: 1001, rounding: 'TEN_CENTS' }) });
    const shares = computeFinalShares(r, [makeBooking('a'), makeBooking('b'), makeBooking('c')]);
    for (const v of Object.values(shares)) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v % 10).toBe(0);
    }
    const total = Object.values(shares).reduce((s, v) => s + v, 0);
    expect(total).toBeLessThanOrEqual(1001 + 3 * 5);
  });

  it('utilise le snapshot figé, pas un recalcul', () => {
    const r = makeRide({ snapshot: makeSnapshot({ calculatedTripCostCents: 900, fuelCostCents: 1 }) });
    expect(computeFinalShares(r, [makeBooking('a')])).toEqual({ a: 900 });
  });

  it('changement de passagers : un passager qui se désiste augmente la part des autres', () => {
    const before = computeFinalShares(ride, [makeBooking('a'), makeBooking('b'), makeBooking('c')]);
    const after = computeFinalShares(ride, [makeBooking('a'), makeBooking('b'), makeBooking('c', { status: 'CANCELLED' })]);
    expect(before.a).toBe(400);
    expect(after.a).toBe(600);
    expect(after.c).toBeUndefined();
  });
});

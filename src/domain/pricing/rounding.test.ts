import { describe, expect, it } from 'vitest';
import { applyMoneyRounding } from './index';

describe('applyMoneyRounding (§21)', () => {
  it('CENT : au plus proche, demi vers le haut', () => {
    expect(applyMoneyRounding(416, 'CENT')).toBe(416);
    expect(applyMoneyRounding(416.4, 'CENT')).toBe(416);
    expect(applyMoneyRounding(416.5, 'CENT')).toBe(417);
    expect(applyMoneyRounding(416.6, 'CENT')).toBe(417);
    expect(applyMoneyRounding(333.3333, 'CENT')).toBe(333);
  });

  it('FIVE_CENTS (0,05 CHF, demi vers le haut)', () => {
    expect(applyMoneyRounding(416, 'FIVE_CENTS')).toBe(415);
    expect(applyMoneyRounding(417, 'FIVE_CENTS')).toBe(415);
    expect(applyMoneyRounding(417.4, 'FIVE_CENTS')).toBe(415);
    expect(applyMoneyRounding(417.5, 'FIVE_CENTS')).toBe(420);
    expect(applyMoneyRounding(418, 'FIVE_CENTS')).toBe(420);
    expect(applyMoneyRounding(1192, 'FIVE_CENTS')).toBe(1190);
    expect(applyMoneyRounding(1193, 'FIVE_CENTS')).toBe(1195);
    expect(applyMoneyRounding(400, 'FIVE_CENTS')).toBe(400);
    expect(applyMoneyRounding(2.4, 'FIVE_CENTS')).toBe(0);
    expect(applyMoneyRounding(2.5, 'FIVE_CENTS')).toBe(5);
  });

  it('TEN_CENTS', () => {
    expect(applyMoneyRounding(414, 'TEN_CENTS')).toBe(410);
    expect(applyMoneyRounding(415, 'TEN_CENTS')).toBe(420);
    expect(applyMoneyRounding(416, 'TEN_CENTS')).toBe(420);
    expect(applyMoneyRounding(400, 'TEN_CENTS')).toBe(400);
    expect(applyMoneyRounding(4.9, 'TEN_CENTS')).toBe(0);
  });

  it('FIFTY_CENTS', () => {
    expect(applyMoneyRounding(424, 'FIFTY_CENTS')).toBe(400);
    expect(applyMoneyRounding(425, 'FIFTY_CENTS')).toBe(450);
    expect(applyMoneyRounding(474.9, 'FIFTY_CENTS')).toBe(450);
    expect(applyMoneyRounding(475, 'FIFTY_CENTS')).toBe(500);
  });

  it('absorbe les erreurs de virgule flottante', () => {
    // 0.1 + 0.2 = 0.30000000000000004 ; 1.005 * 100 = 100.49999999999999
    expect(applyMoneyRounding((0.1 + 0.2) * 100, 'CENT')).toBe(30);
    expect(applyMoneyRounding(1.005 * 100, 'CENT')).toBe(101);
    expect(applyMoneyRounding(4.15 * 100, 'TEN_CENTS')).toBe(420);
  });

  it('résultat toujours entier et multiple du pas', () => {
    for (let c = 0; c < 2000; c += 7.3) {
      expect(Number.isInteger(applyMoneyRounding(c, 'CENT'))).toBe(true);
      expect(applyMoneyRounding(c, 'FIVE_CENTS') % 5).toBe(0);
      expect(applyMoneyRounding(c, 'TEN_CENTS') % 10).toBe(0);
      expect(applyMoneyRounding(c, 'FIFTY_CENTS') % 50).toBe(0);
    }
  });

  it('écart max = demi-pas', () => {
    for (let c = 0; c < 1000; c += 3.7) {
      expect(Math.abs(applyMoneyRounding(c, 'FIFTY_CENTS') - c)).toBeLessThanOrEqual(25 + 1e-9);
    }
  });

  it('non fini → 0, pas de -0', () => {
    expect(applyMoneyRounding(Number.NaN, 'CENT')).toBe(0);
    expect(applyMoneyRounding(Number.POSITIVE_INFINITY, 'CENT')).toBe(0);
    expect(Object.is(applyMoneyRounding(-0.2, 'CENT'), 0)).toBe(true);
  });
});

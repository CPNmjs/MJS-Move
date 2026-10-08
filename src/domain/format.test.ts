import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDayLabel, formatFuelPrice, formatMoney, formatTime } from './format';

/**
 * Normalise les espaces insécables (U+00A0, U+202F) et l'apostrophe des milliers
 * (U+0027 ou U+2019 selon la version d'ICU) produits par Intl.
 */
const n = (s: string): string => s.replace(/\s/g, ' ').replace(/[’']/g, "'");

describe('formatMoney (CHF, fr-CH)', () => {
  it('"4.16 CHF"', () => {
    expect(n(formatMoney(416))).toBe('4.16 CHF');
  });

  it('espace insécable avant la devise', () => {
    expect(formatMoney(416)).toMatch(/^4\.16[  ]CHF$/);
  });

  it('zéro, entiers, milliers', () => {
    expect(n(formatMoney(0))).toBe('0.00 CHF');
    expect(n(formatMoney(1200))).toBe('12.00 CHF');
    expect(n(formatMoney(123_456))).toBe("1'234.56 CHF");
  });

  it('valeur non finie → 0.00 CHF', () => {
    expect(n(formatMoney(Number.NaN))).toBe('0.00 CHF');
  });

  it('montant négatif', () => {
    expect(n(formatMoney(-250))).toMatch(/^-2\.50 CHF$/);
  });
});

describe('formatFuelPrice', () => {
  it('"2.00 CHF/L", jusqu\'à 3 décimales', () => {
    expect(n(formatFuelPrice(200))).toBe('2.00 CHF/L');
    expect(n(formatFuelPrice(185))).toBe('1.85 CHF/L');
    expect(n(formatFuelPrice(185.5))).toBe('1.855 CHF/L');
    expect(n(formatFuelPrice(Number.NaN))).toBe('0.00 CHF/L');
  });
});

describe('formatDate / formatTime (Europe/Zurich)', () => {
  const d = new Date('2026-10-07T06:30:00Z'); // 08:30 à Genève

  it('formatDate', () => {
    expect(n(formatDate(d))).toBe('7 oct. 2026');
    expect(n(formatDate(d, { long: true }))).toBe('mercredi 7 octobre 2026');
  });

  it('formatTime', () => {
    expect(formatTime(d)).toBe('08:30');
    expect(formatTime(new Date('2026-12-15T06:30:00Z'))).toBe('07:30');
  });

  it('formatDateTime', () => {
    expect(n(formatDateTime(d))).toBe('7 oct. 2026 à 08:30');
  });

  it('jour local (Genève) même tard le soir UTC', () => {
    expect(n(formatDate(new Date('2026-10-07T22:30:00Z')))).toBe('8 oct. 2026');
  });
});

describe('formatDayLabel', () => {
  it('"Lun. 7 oct."', () => {
    expect(n(formatDayLabel(new Date('2024-10-07T10:00:00Z')))).toBe('Lun. 7 oct.');
  });

  it('autres jours', () => {
    expect(n(formatDayLabel(new Date('2026-10-07T10:00:00Z')))).toBe('Mer. 7 oct.');
    expect(n(formatDayLabel(new Date('2026-05-03T10:00:00Z')))).toBe('Dim. 3 mai');
  });
});

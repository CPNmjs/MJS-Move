import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDayLabel, formatFuelPrice, formatMoney, formatTime, plural } from './format';

/** Normalise les espaces insécables produits par Intl pour les dates (U+00A0, U+202F). */
const n = (s: string): string => s.replace(/\s/g, ' ');

/** Espace insécable et apostrophe typographique attendus tels quels (formatage sans ICU). */
const NB = ' ';
const AP = '’';

describe('formatMoney (CHF, formatage suisse déterministe)', () => {
  it('"4.16 CHF" avec espace insécable U+00A0', () => {
    expect(formatMoney(416)).toBe(`4.16${NB}CHF`);
  });

  it('zéro, entiers, centimes < 10', () => {
    expect(formatMoney(0)).toBe(`0.00${NB}CHF`);
    expect(formatMoney(5)).toBe(`0.05${NB}CHF`);
    expect(formatMoney(1200)).toBe(`12.00${NB}CHF`);
  });

  it('milliers séparés par l’apostrophe typographique U+2019', () => {
    expect(formatMoney(120_000)).toBe(`1${AP}200.00${NB}CHF`);
    expect(formatMoney(123_456)).toBe(`1${AP}234.56${NB}CHF`);
    expect(formatMoney(99_999_999)).toBe(`999${AP}999.99${NB}CHF`);
    expect(formatMoney(123_456_789)).toBe(`1${AP}234${AP}567.89${NB}CHF`);
  });

  it('arrondi au centime', () => {
    expect(formatMoney(416.4)).toBe(`4.16${NB}CHF`);
    expect(formatMoney(416.6)).toBe(`4.17${NB}CHF`);
  });

  it('valeur non finie → 0.00 CHF', () => {
    expect(formatMoney(Number.NaN)).toBe(`0.00${NB}CHF`);
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe(`0.00${NB}CHF`);
  });

  it('montant négatif : signe en tête, jamais « -0.00 »', () => {
    expect(formatMoney(-250)).toBe(`-2.50${NB}CHF`);
    expect(formatMoney(-123_456)).toBe(`-1${AP}234.56${NB}CHF`);
    expect(formatMoney(-0)).toBe(`0.00${NB}CHF`);
    expect(formatMoney(-0.4)).toBe(`0.00${NB}CHF`);
  });
});

describe('formatFuelPrice', () => {
  it('"2.00 CHF/L", jusqu\'à 3 décimales', () => {
    expect(formatFuelPrice(200)).toBe(`2.00${NB}CHF/L`);
    expect(formatFuelPrice(185)).toBe(`1.85${NB}CHF/L`);
    expect(formatFuelPrice(185.5)).toBe(`1.855${NB}CHF/L`);
    expect(formatFuelPrice(185.04)).toBe(`1.85${NB}CHF/L`);
    expect(formatFuelPrice(Number.NaN)).toBe(`0.00${NB}CHF/L`);
    expect(formatFuelPrice(123_456)).toBe(`1${AP}234.56${NB}CHF/L`);
  });
});

describe('plural', () => {
  it('singulier pour 0 et 1 (règle française), pluriel à partir de 2', () => {
    expect(plural(0, 'place', 'places')).toBe('place');
    expect(plural(1, 'place', 'places')).toBe('place');
    expect(plural(1.5, 'place', 'places')).toBe('place');
    expect(plural(2, 'place', 'places')).toBe('places');
    expect(plural(-3, 'place', 'places')).toBe('places');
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

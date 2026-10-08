import { describe, expect, it } from 'vitest';
import { toDayKey } from '@/domain/recurrence';
import { addDaysToDayKey, endOfParisDay, isValidDayKey, parsePeriod, periodRange, startOfParisDay } from './searchPeriod';

// Mercredi 7 octobre 2026, 10:00 à Paris (UTC+2).
const NOW = new Date('2026-10-07T08:00:00Z');

describe('isValidDayKey', () => {
  it('accepte une date calendaire valide', () => {
    expect(isValidDayKey('2026-10-07')).toBe(true);
    expect(isValidDayKey('2028-02-29')).toBe(true);
  });
  it('refuse les formats ou dates invalides', () => {
    expect(isValidDayKey('2026-02-30')).toBe(false);
    expect(isValidDayKey('07/10/2026')).toBe(false);
    expect(isValidDayKey('')).toBe(false);
    expect(isValidDayKey(null)).toBe(false);
  });
});

describe('addDaysToDayKey', () => {
  it('franchit les fins de mois et d’année', () => {
    expect(addDaysToDayKey('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDaysToDayKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDayKey('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('lève sur une clé invalide', () => {
    expect(() => addDaysToDayKey('x', 1)).toThrow(RangeError);
  });
});

describe('bornes de jour (Europe/Paris)', () => {
  it('début et fin de journée en heure de Paris', () => {
    expect(startOfParisDay('2026-10-07').toISOString()).toBe('2026-10-06T22:00:00.000Z');
    expect(endOfParisDay('2026-10-07').toISOString()).toBe('2026-10-07T21:59:59.999Z');
  });
  it('gère le passage à l’heure d’hiver (journée de 25 h)', () => {
    expect(startOfParisDay('2026-10-25').toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(endOfParisDay('2026-10-25').toISOString()).toBe('2026-10-25T22:59:59.999Z');
  });
});

describe('parsePeriod', () => {
  it('valeur inconnue → 7 jours par défaut', () => {
    expect(parsePeriod(null)).toBe('week');
    expect(parsePeriod('nope')).toBe('week');
    expect(parsePeriod('today')).toBe('today');
  });
});

describe('periodRange', () => {
  it("aujourd'hui : de maintenant à la fin du jour", () => {
    const r = periodRange('today', null, NOW);
    expect(r?.fromDate).toBe(NOW);
    expect(r?.toDate.toISOString()).toBe('2026-10-07T21:59:59.999Z');
  });
  it('demain : journée complète', () => {
    const r = periodRange('tomorrow', null, NOW);
    expect(r?.fromDate.toISOString()).toBe('2026-10-07T22:00:00.000Z');
    expect(r?.toDate.toISOString()).toBe('2026-10-08T21:59:59.999Z');
  });
  it('7 jours : de maintenant à la fin du 7e jour (aujourd’hui inclus)', () => {
    const r = periodRange('week', null, NOW);
    expect(r?.fromDate).toBe(NOW);
    expect(toDayKey(r!.toDate)).toBe('2026-10-13');
  });
  it('date précise future : journée complète', () => {
    const r = periodRange('date', '2026-10-20', NOW);
    expect(r?.fromDate.toISOString()).toBe('2026-10-19T22:00:00.000Z');
    expect(r?.toDate.toISOString()).toBe('2026-10-20T21:59:59.999Z');
  });
  it("date précise = aujourd'hui : ne cherche pas dans le passé", () => {
    const r = periodRange('date', '2026-10-07', NOW);
    expect(r?.fromDate).toBe(NOW);
  });
  it('date absente, invalide ou passée → null', () => {
    expect(periodRange('date', null, NOW)).toBeNull();
    expect(periodRange('date', '2026-13-01', NOW)).toBeNull();
    expect(periodRange('date', '2026-10-06', NOW)).toBeNull();
  });
});

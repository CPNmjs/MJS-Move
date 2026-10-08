import { describe, expect, it } from 'vitest';
import { expandRecurrence, MAX_OCCURRENCES, parisLocalToDate, toDayKey } from './index';

const NOW = new Date('2026-10-07T00:00:00Z'); // mercredi
const iso = (dates: Date[]): string[] => dates.map((d) => d.toISOString());

describe('toDayKey', () => {
  it('jour calendaire de Paris', () => {
    expect(toDayKey(new Date('2026-10-07T12:00:00Z'))).toBe('2026-10-07');
    expect(toDayKey(new Date('2026-10-07T22:30:00Z'))).toBe('2026-10-08'); // 00:30 CEST
    expect(toDayKey(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01'); // 00:30 CET
    expect(toDayKey(new Date('2026-10-07T21:59:00Z'))).toBe('2026-10-07');
  });
});

describe('parisLocalToDate', () => {
  it('heure d’été (UTC+2) et d’hiver (UTC+1)', () => {
    expect(parisLocalToDate('2026-10-07', '07:30').toISOString()).toBe('2026-10-07T05:30:00.000Z');
    expect(parisLocalToDate('2026-12-15', '07:30').toISOString()).toBe('2026-12-15T06:30:00.000Z');
  });

  it('heure inexistante (passage à l’heure d’été) → décalée d’une heure', () => {
    expect(parisLocalToDate('2027-03-28', '02:30').toISOString()).toBe('2027-03-28T01:30:00.000Z');
  });

  it('heure ambiguë (passage à l’heure d’hiver) → première occurrence', () => {
    expect(parisLocalToDate('2026-10-25', '02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('minuit et 23:59', () => {
    expect(toDayKey(parisLocalToDate('2026-10-08', '00:00'))).toBe('2026-10-08');
    expect(toDayKey(parisLocalToDate('2026-10-08', '23:59'))).toBe('2026-10-08');
  });

  it('format invalide → RangeError', () => {
    expect(() => parisLocalToDate('2026-10-8', '07:30')).toThrow(RangeError);
    expect(() => parisLocalToDate('2026-10-08', '7:30')).toThrow(RangeError);
    expect(() => parisLocalToDate('2026-10-08', '24:00')).toThrow(RangeError);
  });
});

describe('expandRecurrence', () => {
  it('lundi/mercredi/vendredi, ignore les dates passées', () => {
    const dates = expandRecurrence(
      {
        startDate: new Date('2026-10-05T10:00:00Z'), // lundi (passé)
        endDate: new Date('2026-10-18T10:00:00Z'),
        weekdays: [1, 3, 5],
        time: '07:30',
      },
      NOW,
    );
    expect(iso(dates)).toEqual([
      '2026-10-07T05:30:00.000Z',
      '2026-10-09T05:30:00.000Z',
      '2026-10-12T05:30:00.000Z',
      '2026-10-14T05:30:00.000Z',
      '2026-10-16T05:30:00.000Z',
    ]);
  });

  it('ignore l’occurrence du jour si l’heure est passée', () => {
    const now = new Date('2026-10-07T06:00:00Z'); // 08:00 Paris
    const dates = expandRecurrence(
      { startDate: now, endDate: new Date('2026-10-08T12:00:00Z'), weekdays: [3, 4], time: '07:30' },
      now,
    );
    expect(iso(dates)).toEqual(['2026-10-08T05:30:00.000Z']);
  });

  it('dimanche = 7', () => {
    const dates = expandRecurrence(
      { startDate: NOW, endDate: new Date('2026-10-20T00:00:00Z'), weekdays: [7], time: '09:00' },
      NOW,
    );
    expect(dates.map(toDayKey)).toEqual(['2026-10-11', '2026-10-18']);
  });

  it('gère le changement d’heure (heure locale constante)', () => {
    const dates = expandRecurrence(
      {
        startDate: new Date('2026-10-23T12:00:00Z'), // vendredi
        endDate: new Date('2026-10-26T12:00:00Z'), // lundi
        weekdays: [1, 5],
        time: '08:00',
      },
      NOW,
    );
    expect(iso(dates)).toEqual(['2026-10-23T06:00:00.000Z', '2026-10-26T07:00:00.000Z']);
  });

  it('dates de début/fin interprétées en jour de Paris', () => {
    // 2026-10-07T22:30Z = jeudi 8 octobre 00:30 à Paris
    const dates = expandRecurrence(
      {
        startDate: new Date('2026-10-07T22:30:00Z'),
        endDate: new Date('2026-10-08T22:30:00Z'), // vendredi 9 à Paris
        weekdays: [3, 4, 5],
        time: '07:00',
      },
      NOW,
    );
    expect(dates.map(toDayKey)).toEqual(['2026-10-08', '2026-10-09']);
  });

  it(`au plus ${MAX_OCCURRENCES} occurrences`, () => {
    const dates = expandRecurrence(
      {
        startDate: new Date('2026-10-08T00:00:00Z'),
        endDate: new Date('2027-12-31T00:00:00Z'),
        weekdays: [1, 2, 3, 4, 5],
        time: '07:30',
      },
      NOW,
    );
    expect(dates).toHaveLength(60);
    expect(toDayKey(dates[0]!)).toBe('2026-10-08');
  });

  it('triées et sans doublon même si weekdays en contient', () => {
    const dates = expandRecurrence(
      { startDate: NOW, endDate: new Date('2026-10-31T00:00:00Z'), weekdays: [5, 1, 1, 5], time: '07:30' },
      NOW,
    );
    const times = dates.map((d) => d.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(times).size).toBe(times.length);
    expect(dates).toHaveLength(7);
  });

  it('cas vides / invalides → []', () => {
    const base = { startDate: NOW, endDate: new Date('2026-10-31T00:00:00Z'), weekdays: [1], time: '07:30' };
    expect(expandRecurrence({ ...base, weekdays: [] }, NOW)).toEqual([]);
    expect(expandRecurrence({ ...base, weekdays: [0, 8] }, NOW)).toEqual([]);
    expect(expandRecurrence({ ...base, time: '7h30' }, NOW)).toEqual([]);
    expect(expandRecurrence({ ...base, endDate: new Date('2026-10-01T00:00:00Z') }, NOW)).toEqual([]);
    expect(expandRecurrence({ ...base, startDate: new Date('invalid') }, NOW)).toEqual([]);
  });

  it('période entièrement passée → []', () => {
    expect(
      expandRecurrence(
        {
          startDate: new Date('2026-09-01T00:00:00Z'),
          endDate: new Date('2026-09-30T00:00:00Z'),
          weekdays: [1, 2, 3, 4, 5],
          time: '07:30',
        },
        NOW,
      ),
    ).toEqual([]);
  });
});

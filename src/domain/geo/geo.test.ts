import { describe, expect, it } from 'vitest';
import { formatDistance, haversineKm, roundLocation } from './index';

const paris = { lat: 48.8566, lng: 2.3522 };
const lyon = { lat: 45.764, lng: 4.8357 };

describe('haversineKm', () => {
  it('distance nulle pour un même point', () => {
    expect(haversineKm(paris, paris)).toBe(0);
  });

  it('Paris → Lyon ≈ 392 km', () => {
    expect(haversineKm(paris, lyon)).toBeGreaterThan(390);
    expect(haversineKm(paris, lyon)).toBeLessThan(393);
  });

  it('symétrique', () => {
    expect(haversineKm(paris, lyon)).toBeCloseTo(haversineKm(lyon, paris), 9);
  });

  it('1° de latitude ≈ 111,19 km', () => {
    expect(haversineKm({ lat: 46, lng: 6 }, { lat: 47, lng: 6 })).toBeCloseTo(111.19, 1);
  });

  it('antipodes ≈ demi-circonférence', () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 })).toBeCloseTo(Math.PI * 6371, 3);
  });
});

describe('roundLocation', () => {
  it('3 décimales par défaut', () => {
    expect(roundLocation({ lat: 46.193456, lng: 6.234567 })).toEqual({ lat: 46.193, lng: 6.235 });
  });

  it('nombre de décimales paramétrable', () => {
    expect(roundLocation({ lat: 46.193456, lng: 6.234567 }, 2)).toEqual({ lat: 46.19, lng: 6.23 });
  });

  it('coordonnées négatives et pas de -0', () => {
    const r = roundLocation({ lat: -0.0001, lng: -1.23456 });
    expect(Object.is(r.lat, 0)).toBe(true);
    expect(r.lng).toBe(-1.235);
  });

  it('écart ≤ ~80 m à 3 décimales', () => {
    const p = { lat: 46.1934999, lng: 6.2344999 };
    expect(haversineKm(p, roundLocation(p))).toBeLessThan(0.08);
  });
});

describe('formatDistance', () => {
  it('mètres sous 1 km', () => {
    expect(formatDistance(0.8)).toBe('800 m');
    expect(formatDistance(0.123)).toBe('120 m');
    expect(formatDistance(0.004)).toBe('0 m');
  });

  it('une décimale entre 1 et 10 km', () => {
    expect(formatDistance(1.5)).toBe('1,5 km');
    expect(formatDistance(2)).toBe('2 km');
    expect(formatDistance(9.94)).toBe('9,9 km');
    expect(formatDistance(0.9996)).toBe('1 km');
  });

  it('entier au-delà de 10 km', () => {
    expect(formatDistance(12)).toBe('12 km');
    expect(formatDistance(12.6)).toBe('13 km');
    expect(formatDistance(9.96)).toBe('10 km');
  });

  it('séparateur de milliers fr-FR', () => {
    expect(formatDistance(1234).replace(/\s/g, ' ')).toBe('1 234 km');
  });

  it('valeurs invalides', () => {
    expect(formatDistance(-3)).toBe('0 m');
    expect(formatDistance(Number.NaN)).toBe('0 m');
    expect(formatDistance(0)).toBe('0 m');
  });
});

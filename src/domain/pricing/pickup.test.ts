import { describe, expect, it } from 'vitest';
import { haversineKm } from '../geo';
import {
  approxCoefficientFromPickup,
  calculatePassengerCoefficient,
  COEFFICIENT_RULES_TOLERANCE,
  coefficientFromPickup,
  cosTaylor,
} from './index';
import { makeRide } from './testFixtures';

// Thonon → MJS Annemasse (fixtures).
const ride = makeRide();
const dep = ride.departure.location;
const dest = ride.destination.location;
const mid = { lat: (dep.lat + dest.lat) / 2, lng: (dep.lng + dest.lng) / 2 };

describe('coefficientFromPickup (§20)', () => {
  it('prise en charge au départ du conducteur → 1', () => {
    expect(coefficientFromPickup(dep, ride)).toBe(1);
  });

  it('prise en charge à mi-chemin → ~0,5', () => {
    const c = coefficientFromPickup(mid, ride);
    expect(c).toBeGreaterThan(0.49);
    expect(c).toBeLessThan(0.51);
  });

  it('prise en charge à destination → 0', () => {
    expect(coefficientFromPickup(dest, ride)).toBe(0);
  });

  it('plus loin que le conducteur → borné à 1', () => {
    expect(coefficientFromPickup({ lat: 46.5, lng: 6.7 }, ride)).toBe(1);
  });

  it('départ = destination → 0', () => {
    const r = makeRide({ departure: { ...ride.departure, location: dest } });
    expect(coefficientFromPickup(mid, r)).toBe(0);
  });

  it('identique au calcul historique depuis le domicile', () => {
    const home = { lat: 46.3, lng: 6.35 };
    expect(coefficientFromPickup(home, ride)).toBe(
      calculatePassengerCoefficient(haversineKm(home, dest), haversineKm(dep, dest)),
    );
  });
});

describe('cosTaylor', () => {
  it('précis à < 1e-4 jusqu’à 50°', () => {
    for (const deg of [0, 30, 45, 46.2, 50]) {
      const x = (deg * Math.PI) / 180;
      expect(Math.abs(cosTaylor(x) - Math.cos(x))).toBeLessThan(1e-4);
    }
  });
});

describe('approxCoefficientFromPickup (miroir firestore.rules) vs haversine', () => {
  const geneva = { label: 'Genève', city: 'Genève', location: { lat: 46.204, lng: 6.143 } };
  const mjs = { label: 'MJS', city: 'Annemasse', location: { lat: 46.193, lng: 6.234 }, isMjs: true };
  const cases: Array<{ name: string; departure: { lat: number; lng: number }; pickup: { lat: number; lng: number } }> = [
    { name: 'Thonon → MJS, pris à Douvaine', departure: { lat: 46.371, lng: 6.48 }, pickup: { lat: 46.306, lng: 6.304 } },
    { name: 'Annecy → MJS, pris à Cruseilles', departure: { lat: 45.899, lng: 6.129 }, pickup: { lat: 46.034, lng: 6.108 } },
    { name: 'Bonneville → MJS, pris à Reignier', departure: { lat: 46.078, lng: 6.402 }, pickup: { lat: 46.134, lng: 6.27 } },
    { name: 'Genève → MJS, pris à Thônex', departure: geneva.location, pickup: { lat: 46.193, lng: 6.199 } },
    { name: 'Cluses → MJS, pris à Saint-Julien', departure: { lat: 46.06, lng: 6.58 }, pickup: { lat: 46.144, lng: 6.081 } },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const r = makeRide({ departure: { label: 'D', city: 'D', location: c.departure }, destination: mjs });
      const exact = coefficientFromPickup(c.pickup, r);
      const approx = approxCoefficientFromPickup(c.pickup, r);
      expect(Math.abs(exact - approx)).toBeLessThan(0.005);
      expect(Math.abs(exact - approx)).toBeLessThan(COEFFICIENT_RULES_TOLERANCE);
    });
  }

  it('bornes : départ = destination → 0 ; plus loin → 1', () => {
    const same = makeRide({ departure: { label: 'D', city: 'D', location: mjs.location }, destination: mjs });
    expect(approxCoefficientFromPickup(geneva.location, same)).toBe(0);
    const r = makeRide({ departure: { label: 'D', city: 'D', location: { lat: 46.2, lng: 6.2 } }, destination: mjs });
    expect(approxCoefficientFromPickup(geneva.location, r)).toBe(1);
  });
});

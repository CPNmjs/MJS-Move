/**
 * Coefficient de distance depuis le point de prise en charge (§20) : point de RDV convenu s'il existe,
 * sinon domicile du passager. Fonctions pures.
 */
import { haversineKm } from '../geo';
import type { GeoPoint, Ride } from '../types';
import { calculatePassengerCoefficient } from './passenger';

/**
 * Coefficient d'un passager pris en charge en `pickup` :
 * `vol d'oiseau(pickup → destination) / vol d'oiseau(départ conducteur → destination)`, borné [0, 1]
 * (0 si départ = destination).
 */
export function coefficientFromPickup(pickup: GeoPoint, ride: Pick<Ride, 'departure' | 'destination'>): number {
  return calculatePassengerCoefficient(
    haversineKm(pickup, ride.destination.location),
    haversineKm(ride.departure.location, ride.destination.location),
  );
}

/** Tolérance acceptée par firestore.rules entre le coefficient écrit et leur propre approximation. */
export const COEFFICIENT_RULES_TOLERANCE = 0.03;

const RAD = Math.PI / 180;

/** cos(x) par Taylor à l'ordre 6 (x en radians) — identique à firestore.rules (pas de trigonométrie). */
export function cosTaylor(x: number): number {
  const x2 = x * x;
  return 1 - x2 / 2 + (x2 * x2) / 24 - (x2 * x2 * x2) / 720;
}

/** Carré d'une distance équirectangulaire (unités : rad²), comme dans firestore.rules. */
function equirectSq(a: GeoPoint, b: GeoPoint): number {
  const x = (b.lng - a.lng) * RAD * cosTaylor(((a.lat + b.lat) / 2) * RAD);
  const y = (b.lat - a.lat) * RAD;
  return x * x + y * y;
}

/**
 * Miroir TypeScript du calcul approché de firestore.rules (`approxCoefficient`) : équirectangulaire,
 * cos(latitude moyenne) par Taylor, ratio borné [0, 1], 0 si départ = destination.
 * Sert aux tests de cohérence avec {@link coefficientFromPickup}.
 */
export function approxCoefficientFromPickup(pickup: GeoPoint, ride: Pick<Ride, 'departure' | 'destination'>): number {
  const dd = equirectSq(ride.departure.location, ride.destination.location);
  if (dd <= 0) return 0;
  const dp = equirectSq(pickup, ride.destination.location);
  return dp >= dd ? 1 : Math.sqrt(dp / dd);
}

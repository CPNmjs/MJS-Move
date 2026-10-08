/**
 * Utilitaires géographiques purs (pas d'appel réseau).
 */
import type { GeoPoint } from '../types';

/** Rayon terrestre moyen (km). */
export const EARTH_RADIUS_KM = 6371;

const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Distance à vol d'oiseau (formule de haversine), en km. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Arrondit une position (par défaut 3 décimales ≈ 110 m) pour ne pas exposer une adresse exacte.
 */
export function roundLocation(p: GeoPoint, decimals = 3): GeoPoint {
  const factor = 10 ** Math.max(0, Math.floor(decimals));
  const r = (v: number): number => {
    const x = Math.round(v * factor) / factor;
    return x === 0 ? 0 : x; // évite -0
  };
  return { lat: r(p.lat), lng: r(p.lng) };
}

const kmOneDecimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const kmInteger = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/**
 * Formate une distance pour l'affichage :
 * - < 1 km : mètres arrondis à 10 m ("800 m") ;
 * - < 10 km : une décimale au plus ("1,5 km", "2 km") ;
 * - ≥ 10 km : entier ("12 km").
 * Valeur négative ou invalide → "0 m".
 */
export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0 m';
  const meters = Math.round((km * 1000) / 10) * 10;
  if (meters < 1000) return `${meters} m`;
  const oneDecimal = Math.round(km * 10) / 10;
  if (oneDecimal < 10) return `${kmOneDecimal.format(oneDecimal)} km`;
  return `${kmInteger.format(Math.round(km))} km`;
}

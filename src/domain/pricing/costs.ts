import type { AppSettings } from '../types';
import { roundToCent } from './rounding';

/** Nombre positif fini, sinon 0 (protège les calculs des valeurs manquantes / invalides). */
export function safePositive(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Coût carburant (§14) : `distance_km × consommation_L/100km / 100 × prix_au_litre`.
 * Ex. 32 km × 6,5 L/100 × 200 c/L = 416 c (4,16 CHF).
 *
 * @returns centimes, arrondis au centime (demi vers le haut). 0 si une entrée est manquante,
 *          négative ou non finie.
 */
export function calculateFuelCost(
  roadDistanceKm: number,
  consumptionLPer100: number,
  fuelPricePerLiterCents: number,
): number {
  const km = safePositive(roadDistanceKm);
  const consumption = safePositive(consumptionLPer100);
  const price = safePositive(fuelPricePerLiterCents);
  return roundToCent((km * consumption * price) / 100);
}

export type WorkingDaysSettings = Pick<
  AppSettings,
  'weeksPerYear' | 'daysPerWeek' | 'vacationWeeks' | 'extraDaysOff' | 'workingDaysMode' | 'workingDaysManual'
>;

/**
 * Nombre de jours travaillés de référence (§12).
 * - `MANUAL`   : `workingDaysManual`.
 * - `COMPUTED` : `semaines × jours/semaine − (congés × jours/semaine + jours supplémentaires)`
 *               ex. 52×5 − (6×5+2) = 228.
 *
 * @returns un nombre ≥ 0 (0 si incohérent : sera traité comme "pas de parking" par
 *          {@link calculateParkingDailyCost}).
 */
export function computeWorkingDays(s: WorkingDaysSettings): number {
  if (s.workingDaysMode === 'MANUAL') return safePositive(s.workingDaysManual);
  const days = safePositive(s.daysPerWeek);
  const total = safePositive(s.weeksPerYear) * days;
  const off = safePositive(s.vacationWeeks) * days + safePositive(s.extraDaysOff);
  return Math.max(0, total - off);
}

/**
 * Coût parking journalier (§13) : `parking annuel / jours travaillés`.
 * Ex. 120 000 c / 228 = 526 c (5,26 CHF/jour).
 *
 * @returns centimes arrondis au centime ; 0 si parking manquant ou jours travaillés ≤ 0
 *          (pas de division par zéro).
 */
export function calculateParkingDailyCost(annualParkingCostCents: number, workingDays: number): number {
  const annual = safePositive(annualParkingCostCents);
  const days = safePositive(workingDays);
  if (annual === 0 || days === 0) return 0;
  return roundToCent(annual / days);
}

export interface ParkingCapResult {
  /** Coût annuel retenu (centimes, ≥ 0), après plafonnement. */
  usedCents: number;
  /** true si le coût déclaré dépassait le plafond et a été ramené au plafond. */
  capped: boolean;
}

/**
 * Plafond anti-fraude du parking annuel (`AppSettings.maxAnnualParkingCostCents`).
 * `capCents` null / absent / invalide = pas de plafond ; un plafond négatif est traité comme 0.
 * Ex. 500 000 c déclarés, plafond 240 000 c → { usedCents: 240 000, capped: true }.
 */
export function applyParkingCap(annualParkingCostCents: number | null, capCents: number | null | undefined): ParkingCapResult {
  const declared = roundToCent(safePositive(annualParkingCostCents));
  if (typeof capCents !== 'number' || !Number.isFinite(capCents)) return { usedCents: declared, capped: false };
  const cap = Math.max(0, Math.floor(capCents));
  return declared > cap ? { usedCents: cap, capped: true } : { usedCents: declared, capped: false };
}

export interface TripCostInput {
  fuelCostCents: number;
  parkingDailyCostCents: number;
  tollCents: number;
  includeParking: boolean;
  includeToll: boolean;
}

/**
 * Coût total du trajet (§17) : `carburant + parking journalier + péage`,
 * chaque poste optionnel pouvant être désactivé par l'admin.
 * Ex. 416 + 526 + 250 = 1192 c (11,92 CHF).
 */
export function calculateTripCost(input: TripCostInput): number {
  const fuel = safePositive(input.fuelCostCents);
  const parking = input.includeParking ? safePositive(input.parkingDailyCostCents) : 0;
  const toll = input.includeToll ? safePositive(input.tollCents) : 0;
  return roundToCent(fuel + parking + toll);
}

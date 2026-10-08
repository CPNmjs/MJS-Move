import type { AppSettings, RideSnapshot, VehicleProfile } from '../types';
import {
  applyParkingCap,
  calculateFuelCost,
  calculateParkingDailyCost,
  calculateTripCost,
  computeWorkingDays,
  safePositive,
} from './costs';
import { roundToCent } from './rounding';

export type SnapshotSettings = Pick<
  AppSettings,
  | 'fuelPricePerLiterCents'
  | 'weeksPerYear'
  | 'daysPerWeek'
  | 'vacationWeeks'
  | 'extraDaysOff'
  | 'workingDaysMode'
  | 'workingDaysManual'
  | 'rounding'
  | 'includeParking'
  | 'includeToll'
  | 'maxAnnualParkingCostCents'
>;

export interface RideSnapshotInput {
  /** Paramètres admin courants (`AppSettings` complet accepté). */
  settings: SnapshotSettings;
  /** Véhicule du conducteur (`user.vehicle` accepté). Valeurs null → 0. */
  vehicle: Pick<VehicleProfile, 'consumptionLPer100' | 'annualParkingCostCents'>;
  roadDistanceKm: number;
  distanceSource: RideSnapshot['distanceSource'];
  tollCents: number;
}

export type SnapshotWarning = 'CONSUMPTION_MISSING' | 'PARKING_MISSING' | 'PARKING_CAPPED';

/** Le plafond MJS du parking réduit-il le coût retenu ? (uniquement si le parking est inclus). */
function isParkingCapped(input: Pick<RideSnapshotInput, 'settings' | 'vehicle'>): boolean {
  return (
    input.settings.includeParking &&
    applyParkingCap(input.vehicle.annualParkingCostCents, input.settings.maxAnnualParkingCostCents).capped
  );
}

/**
 * Avertissements à afficher avant publication (données manquantes remplacées par 0
 * dans le snapshot). `PARKING_MISSING` n'est levé que si le parking est inclus par l'admin.
 * `PARKING_CAPPED` : le coût annuel déclaré dépasse le plafond MJS (parking inclus) et sera ramené au plafond.
 */
export function getSnapshotWarnings(input: Pick<RideSnapshotInput, 'settings' | 'vehicle'>): SnapshotWarning[] {
  const warnings: SnapshotWarning[] = [];
  if (safePositive(input.vehicle.consumptionLPer100) === 0) warnings.push('CONSUMPTION_MISSING');
  if (input.settings.includeParking && safePositive(input.vehicle.annualParkingCostCents) === 0) {
    warnings.push('PARKING_MISSING');
  }
  if (isParkingCapped(input)) warnings.push('PARKING_CAPPED');
  return warnings;
}

/**
 * Fige les paramètres de calcul au moment de la publication (§18).
 * Un changement ultérieur des paramètres admin ou du véhicule n'affecte pas ce snapshot.
 *
 * Conventions :
 * - consommation / parking manquants (null) → 0 (voir {@link getSnapshotWarnings}) ;
 * - `parkingDailyCostCents` et `tollUsedCents` sont les montants **appliqués** : 0 si
 *   `includeParking` / `includeToll` est désactivé ;
 * - invariant : `calculatedTripCostCents = fuelCostCents + parkingDailyCostCents + tollUsedCents` ;
 * - plafond anti-fraude : `annualParkingCostUsedCents = min(parking déclaré, settings.maxAnnualParkingCostCents)`
 *   (toujours appliqué, même parking exclu, pour rester conforme aux Security Rules) ; `parkingCapApplied`
 *   n'est vrai que si le plafond a réduit un parking effectivement INCLUS dans le coût.
 *
 * @returns un objet gelé (`Object.freeze`).
 */
export function buildRideSnapshot(input: RideSnapshotInput): RideSnapshot {
  const { settings, vehicle } = input;
  const consumptionUsed = safePositive(vehicle.consumptionLPer100);
  const parking = applyParkingCap(vehicle.annualParkingCostCents, settings.maxAnnualParkingCostCents);
  const annualParkingCostUsedCents = parking.usedCents;
  const parkingCapApplied = settings.includeParking && parking.capped;
  const fuelPriceUsedCents = safePositive(settings.fuelPricePerLiterCents);
  const roadDistanceKm = safePositive(input.roadDistanceKm);
  const workingDaysUsed = computeWorkingDays(settings);

  const fuelCostCents = calculateFuelCost(roadDistanceKm, consumptionUsed, fuelPriceUsedCents);
  const parkingDailyCostCents = settings.includeParking
    ? calculateParkingDailyCost(annualParkingCostUsedCents, workingDaysUsed)
    : 0;
  const tollUsedCents = settings.includeToll ? roundToCent(safePositive(input.tollCents)) : 0;

  const calculatedTripCostCents = calculateTripCost({
    fuelCostCents,
    parkingDailyCostCents,
    tollCents: tollUsedCents,
    includeParking: true,
    includeToll: true,
  });

  return Object.freeze({
    fuelPriceUsedCents,
    workingDaysUsed,
    annualParkingCostUsedCents,
    parkingCapApplied,
    consumptionUsed,
    roadDistanceKm,
    tollUsedCents,
    fuelCostCents,
    parkingDailyCostCents,
    calculatedTripCostCents,
    rounding: settings.rounding,
    distanceSource: input.distanceSource,
  });
}

/**
 * Nouveau snapshot avec un péage modifié (trajet OPEN, §16) : recalcule uniquement le total,
 * sans relire les paramètres admin. Le snapshot d'origine n'est pas modifié.
 * Si le péage était désactivé par l'admin, l'appelant doit passer 0.
 */
export function withUpdatedToll(snapshot: RideSnapshot, tollCents: number): RideSnapshot {
  const tollUsedCents = roundToCent(safePositive(tollCents));
  return Object.freeze({
    ...snapshot,
    tollUsedCents,
    calculatedTripCostCents: calculateTripCost({
      fuelCostCents: snapshot.fuelCostCents,
      parkingDailyCostCents: snapshot.parkingDailyCostCents,
      tollCents: tollUsedCents,
      includeParking: true,
      includeToll: true,
    }),
  });
}

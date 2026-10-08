/**
 * Module métier de tarification (§50) — fonctions pures, sans dépendance Firebase/React.
 * Tous les montants sont en centimes entiers.
 */
export { applyMoneyRounding, ROUNDING_STEP_CENTS } from './rounding';
export {
  calculateFuelCost,
  computeWorkingDays,
  calculateParkingDailyCost,
  calculateTripCost,
  applyParkingCap,
} from './costs';
export type { ParkingCapResult, TripCostInput, WorkingDaysSettings } from './costs';
export {
  calculatePassengerCoefficient,
  calculatePassengerShare,
  estimateShareForNewPassenger,
  computeFinalShares,
} from './passenger';
export {
  coefficientFromPickup,
  approxCoefficientFromPickup,
  cosTaylor,
  COEFFICIENT_RULES_TOLERANCE,
} from './pickup';
export { buildRideSnapshot, getSnapshotWarnings, withUpdatedToll } from './snapshot';
export type { RideSnapshotInput, SnapshotSettings, SnapshotWarning } from './snapshot';

import type { Booking, Ride, RoundingRule } from '../types';
import { safePositive } from './costs';
import { applyMoneyRounding } from './rounding';

/** Borne une valeur dans [0, 1] ; NaN → 0. */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Coefficient de distance (§20) : `distance passager→destination / distance conducteur→destination`
 * (distances à vol d'oiseau), borné à [0, 1].
 *
 * @returns 0 si `driverToDestKm` ≤ 0 ou entrée invalide.
 */
export function calculatePassengerCoefficient(passengerToDestKm: number, driverToDestKm: number): number {
  if (!Number.isFinite(driverToDestKm) || driverToDestKm <= 0) return 0;
  if (!Number.isFinite(passengerToDestKm) || passengerToDestKm <= 0) return 0;
  return clamp01(passengerToDestKm / driverToDestKm);
}

/**
 * Participation d'un passager (§19-§20) : `(coût total / passagers confirmés) × coefficient`,
 * puis arrondi selon `rounding` (voir {@link applyMoneyRounding}). Le conducteur n'est pas
 * compté dans la division. Ex. 1200 c / 3 × 0,5 = 200 c.
 *
 * @returns centimes ; 0 si aucun passager confirmé (pas de division par zéro).
 *          Le coefficient est borné à [0, 1].
 */
export function calculatePassengerShare(
  tripCostCents: number,
  confirmedPassengers: number,
  coefficient: number,
  rounding: RoundingRule,
): number {
  const passengers = Math.floor(safePositive(confirmedPassengers));
  if (passengers === 0) return 0;
  const cost = safePositive(tripCostCents);
  return applyMoneyRounding((cost / passengers) * clamp01(coefficient), rounding);
}

/**
 * Participation estimée affichée à un passager qui n'est pas encore confirmé (§22) :
 * calculée comme s'il rejoignait les passagers déjà confirmés (`seatsTaken + 1`),
 * sur le coût figé du snapshot du trajet.
 */
export function estimateShareForNewPassenger(ride: Ride, coefficient: number): number {
  const seatsTaken = Math.floor(safePositive(ride.seatsTaken));
  return calculatePassengerShare(
    ride.snapshot.calculatedTripCostCents,
    seatsTaken + 1,
    coefficient,
    ride.snapshot.rounding,
  );
}

/**
 * Parts finales figées à la clôture (§22).
 *
 * - Seules les réservations `CONFIRMED` sont prises en compte (les autres sont ignorées,
 *   un identifiant en double n'est compté qu'une fois).
 * - Base = `snapshot.calculatedTripCostCents / nombre de confirmés`, pondérée par le
 *   `coefficient` (borné [0,1]) enregistré sur chaque réservation.
 *
 * Stratégie d'arrondi : **chaque part est arrondie individuellement** selon
 * `snapshot.rounding` (au plus proche, demi vers le haut). La somme des parts peut donc
 * différer du coût total de quelques centimes (et être nettement inférieure lorsque des
 * coefficients < 1 s'appliquent) : c'est voulu, chaque passager paie sa part pondérée par son
 * coefficient et le conducteur absorbe l'écart. Aucun "rééquilibrage" n'est fait pour qu'un
 * passager ne paie jamais plus que sa propre part théorique arrondie.
 *
 * @returns `bookingId → centimes` ; objet vide si aucun passager confirmé.
 */
export function computeFinalShares(ride: Ride, confirmed: Booking[]): Record<string, number> {
  const unique = new Map<string, Booking>();
  for (const booking of confirmed) {
    if (booking.status === 'CONFIRMED' && !unique.has(booking.id)) unique.set(booking.id, booking);
  }
  const count = unique.size;
  const shares: Record<string, number> = {};
  for (const booking of unique.values()) {
    shares[booking.id] = calculatePassengerShare(
      ride.snapshot.calculatedTripCostCents,
      count,
      booking.coefficient,
      ride.snapshot.rounding,
    );
  }
  return shares;
}

/**
 * Logique de présentation du détail d'un trajet côté passager (§11, §19-§22, §37).
 * Pure et testée (rideDetailModel.test.ts) : aucune formule métier ici, uniquement des appels
 * au module `@/domain/pricing` / `@/domain/geo`.
 */
import type { Booking, GeoPoint, Ride } from '@/domain/types';
import { haversineKm } from '@/domain/geo';
import { calculatePassengerCoefficient, calculatePassengerShare, estimateShareForNewPassenger } from '@/domain/pricing';
import { AppError } from '@/services/contracts';

/** État de l'action « Demander une place » vu par le passager courant. */
export type PassengerRideState =
  | 'CAN_REQUEST' // demande possible
  | 'PENDING' // demande envoyée, en attente du conducteur
  | 'CONFIRMED' // place confirmée
  | 'REJECTED' // demande refusée par le conducteur
  | 'FULL' // plus de place
  | 'DEPARTED' // départ passé, trajet pas encore clôturé
  | 'COMPLETED' // trajet terminé
  | 'CANCELLED'; // trajet annulé par le conducteur

export function seatsLeft(ride: Pick<Ride, 'seatsTotal' | 'seatsTaken'>): number {
  return Math.max(0, ride.seatsTotal - ride.seatsTaken);
}

export function passengerRideState(ride: Ride, booking: Booking | null, now: Date = new Date()): PassengerRideState {
  if (ride.status === 'CANCELLED') return 'CANCELLED';
  if (ride.status === 'COMPLETED') return 'COMPLETED';
  if (booking?.status === 'CONFIRMED') return 'CONFIRMED';
  if (booking?.status === 'PENDING') return 'PENDING';
  if (booking?.status === 'REJECTED') return 'REJECTED';
  if (ride.departureAt.getTime() <= now.getTime()) return 'DEPARTED';
  if (seatsLeft(ride) === 0) return 'FULL';
  return 'CAN_REQUEST';
}

/** Le passager peut-il annuler sa demande / sa place ? (trajet ouvert, demande active) */
export function canCancelBooking(ride: Ride, booking: Booking | null): boolean {
  return ride.status === 'OPEN' && (booking?.status === 'PENDING' || booking?.status === 'CONFIRMED');
}

export interface PassengerPricing {
  /** Distance vol d'oiseau domicile → départ du conducteur (km), null si inconnue. */
  distanceToDepartureKm: number | null;
  /** Coefficient de distance §20, [0,1]. */
  coefficient: number;
  /** Nombre de passagers confirmés utilisé pour la division. */
  passengers: number;
  /** Participation (centimes). */
  shareCents: number;
  /** `final` si le trajet est clôturé et la part figée. */
  kind: 'estimated' | 'final';
}

/**
 * Participation du passager courant.
 * - Trajet clôturé avec part figée → part finale (`ride.finalShares[booking.id]`).
 * - Place confirmée → part sur les `seatsTaken` confirmés (il en fait déjà partie).
 * - Sinon → estimation comme s'il rejoignait les confirmés (`estimateShareForNewPassenger`).
 * Le coefficient enregistré sur la demande fait foi ; à défaut il est calculé depuis le domicile.
 * Sans domicile connu, coefficient 1 (estimation haute, par prudence).
 */
export function passengerPricing(ride: Ride, booking: Booking | null, home: GeoPoint | null): PassengerPricing {
  const distanceToDepartureKm = home
    ? haversineKm(home, ride.departure.location)
    : (booking?.distanceToDepartureKm ?? null);
  const coefficient = booking
    ? booking.coefficient
    : home
      ? calculatePassengerCoefficient(
          haversineKm(home, ride.destination.location),
          haversineKm(ride.departure.location, ride.destination.location),
        )
      : 1;

  const finalShare = booking && ride.finalShares ? ride.finalShares[booking.id] : undefined;
  if (ride.status === 'COMPLETED' && finalShare !== undefined && ride.finalShares) {
    return {
      distanceToDepartureKm,
      coefficient,
      passengers: Object.keys(ride.finalShares).length,
      shareCents: finalShare,
      kind: 'final',
    };
  }
  if (booking?.status === 'CONFIRMED') {
    const passengers = Math.max(1, ride.seatsTaken);
    return {
      distanceToDepartureKm,
      coefficient,
      passengers,
      shareCents: calculatePassengerShare(ride.snapshot.calculatedTripCostCents, passengers, coefficient, ride.snapshot.rounding),
      kind: 'estimated',
    };
  }
  return {
    distanceToDepartureKm,
    coefficient,
    passengers: Math.max(0, ride.seatsTaken) + 1,
    shareCents: estimateShareForNewPassenger(ride, coefficient),
    kind: 'estimated',
  };
}

/** Codes d'erreur de réservation qui rendent les données affichées obsolètes (→ recharger). */
const STALE_CODES = new Set<AppError['code']>(['RIDE_FULL', 'ALREADY_REQUESTED', 'RIDE_NOT_OPEN']);

/** Message explicite pour une erreur de réservation connue, sinon null. */
export function bookingErrorMessage(e: unknown): string | null {
  if (!(e instanceof AppError)) return null;
  switch (e.code) {
    case 'RIDE_FULL':
      return 'Ce trajet vient d’être complété : il ne reste plus de place.';
    case 'ALREADY_REQUESTED':
      return 'Vous avez déjà une demande en cours sur ce trajet.';
    case 'RIDE_NOT_OPEN':
      return 'Ce trajet n’est plus ouvert aux réservations (annulé, terminé ou déjà parti).';
    default:
      return null;
  }
}

/** L'erreur indique-t-elle que l'état du trajet a changé côté serveur ? */
export function isStaleBookingError(e: unknown): boolean {
  return e instanceof AppError && STALE_CODES.has(e.code);
}

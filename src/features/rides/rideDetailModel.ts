/**
 * Logique de présentation du détail d'un trajet côté passager (§11, §19-§22, §37).
 * Pure et testée (rideDetailModel.test.ts) : aucune formule métier ici, uniquement des appels
 * au module `@/domain/pricing` / `@/domain/geo`.
 */
import type { Booking, GeoPoint, MeetingPointDetails, Ride } from '@/domain/types';
import { haversineKm } from '@/domain/geo';
import {
  calculatePassengerCoefficient,
  calculatePassengerShare,
  coefficientFromPickup,
  estimateShareForNewPassenger,
} from '@/domain/pricing';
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

/** Base du coefficient : domicile du passager ou point de RDV convenu. */
export type CoefficientBasis = 'HOME' | 'MEETING_POINT';

export interface PassengerPricing {
  /** Distance vol d'oiseau domicile → départ du conducteur (km), null si inconnue. */
  distanceToDepartureKm: number | null;
  /** Coefficient de distance §20, [0,1]. */
  coefficient: number;
  /** Lieu de prise en charge à partir duquel le coefficient est calculé. */
  basis: CoefficientBasis;
  /** Libellé du point de RDV convenu (basis MEETING_POINT, s'il est connu), sinon null. */
  pickupLabel: string | null;
  /** Distance vol d'oiseau restante prise en charge → destination (km), null si inconnue. */
  pickupToDestinationKm: number | null;
  /** Nombre de passagers confirmés utilisé pour la division. */
  passengers: number;
  /** Participation (centimes). */
  shareCents: number;
  /** `final` si le trajet est clôturé et la part figée. */
  kind: 'estimated' | 'final';
}

/** Base d'un coefficient enregistré (anciens docs sans champ → domicile). */
export function bookingCoefficientBasis(booking: Pick<Booking, 'coefficientBasis'>): CoefficientBasis {
  return booking.coefficientBasis === 'MEETING_POINT' ? 'MEETING_POINT' : 'HOME';
}

/** Coefficient en pourcentage entier (« 75 % », espace insécable). */
export function formatCoefficientPercent(c: number): string {
  const pct = Number.isFinite(c) ? Math.round(Math.min(1, Math.max(0, c)) * 100) : 0;
  return `${pct} %`;
}

/** Phrase d'explication de la base du calcul. */
export function coefficientBasisText(basis: CoefficientBasis, pickupLabel: string | null): string {
  if (basis === 'MEETING_POINT') {
    return pickupLabel ? `Calculée depuis le point de RDV convenu (${pickupLabel})` : 'Calculée depuis le point de RDV convenu';
  }
  return 'Calculée depuis votre domicile';
}

/**
 * Participation du passager courant.
 * - Trajet clôturé avec part figée → part finale (`ride.finalShares[booking.id]`).
 * - Place confirmée → part sur les `seatsTaken` confirmés (il en fait déjà partie).
 * - Sinon → estimation comme s'il rejoignait les confirmés (`estimateShareForNewPassenger`).
 * Coefficient : celui enregistré sur la demande fait foi (sa base : `booking.coefficientBasis`) ;
 * sans demande, calculé depuis le point de RDV convenu s'il existe, sinon depuis le domicile.
 * Sans domicile connu, coefficient 1 (estimation haute, par prudence).
 */
export function passengerPricing(
  ride: Ride,
  booking: Booking | null,
  home: GeoPoint | null,
  agreed: Pick<MeetingPointDetails, 'label' | 'location'> | null = null,
): PassengerPricing {
  const distanceToDepartureKm = home
    ? haversineKm(home, ride.departure.location)
    : (booking?.distanceToDepartureKm ?? null);

  let coefficient: number;
  let basis: CoefficientBasis;
  if (booking) {
    coefficient = booking.coefficient;
    basis = bookingCoefficientBasis(booking);
  } else if (agreed) {
    coefficient = coefficientFromPickup(agreed.location, ride);
    basis = 'MEETING_POINT';
  } else {
    coefficient = home
      ? calculatePassengerCoefficient(
          haversineKm(home, ride.destination.location),
          haversineKm(ride.departure.location, ride.destination.location),
        )
      : 1;
    basis = 'HOME';
  }
  const pickup = basis === 'MEETING_POINT' ? (agreed?.location ?? null) : home;
  const pickupToDestinationKm = pickup ? haversineKm(pickup, ride.destination.location) : null;
  const pickupLabel = basis === 'MEETING_POINT' ? (agreed?.label ?? null) : null;
  const base = { distanceToDepartureKm, coefficient, basis, pickupLabel, pickupToDestinationKm };

  const finalShare = booking && ride.finalShares ? ride.finalShares[booking.id] : undefined;
  if (ride.status === 'COMPLETED' && finalShare !== undefined && ride.finalShares) {
    return { ...base, passengers: Object.keys(ride.finalShares).length, shareCents: finalShare, kind: 'final' };
  }
  if (booking?.status === 'CONFIRMED') {
    const passengers = Math.max(1, ride.seatsTaken);
    return {
      ...base,
      passengers,
      shareCents: calculatePassengerShare(ride.snapshot.calculatedTripCostCents, passengers, coefficient, ride.snapshot.rounding),
      kind: 'estimated',
    };
  }
  return {
    ...base,
    passengers: Math.max(0, ride.seatsTaken) + 1,
    shareCents: estimateShareForNewPassenger(ride, coefficient),
    kind: 'estimated',
  };
}

/**
 * Participation affichée dans une liste de résultats (accueil, recherche) : si j'ai une demande active
 * sur ce trajet, la part suit le coefficient de MA réservation (domicile ou point de RDV convenu) ;
 * sinon l'estimation calculée par le service (depuis le domicile).
 */
export function listedShareCents(r: { ride: Ride; estimatedShareCents: number; myBooking: Booking | null }): number {
  const b = r.myBooking;
  if (b && (b.status === 'PENDING' || b.status === 'CONFIRMED')) return passengerPricing(r.ride, b, null).shareCents;
  return r.estimatedShareCents;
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

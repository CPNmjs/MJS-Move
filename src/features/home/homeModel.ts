/**
 * Logique de présentation de l'accueil (§35) — pure et testée (homeModel.test.ts).
 */
import type { Booking, Ride } from '@/domain/types';
import { getParisParts } from '@/domain/recurrence';
import type { RideSearchResult } from '@/services/contracts';

export type NextTrip =
  | { role: 'passenger'; ride: Ride; booking: Booking }
  | { role: 'driver'; ride: Ride };

/**
 * Prochain trajet de l'utilisateur, comme passager (demande en attente ou confirmée) ou comme
 * conducteur (trajet ouvert) — le plus proche dans le temps, à venir.
 */
export function pickNextTrip(
  asPassenger: ReadonlyArray<{ booking: Booking; ride: Ride }>,
  asDriver: ReadonlyArray<Ride>,
  now: Date = new Date(),
): NextTrip | null {
  const t = now.getTime();
  let best: NextTrip | null = null;
  const consider = (candidate: NextTrip) => {
    if (!best || candidate.ride.departureAt.getTime() < best.ride.departureAt.getTime()) best = candidate;
  };
  for (const { booking, ride } of asPassenger) {
    if (ride.status !== 'OPEN' || ride.departureAt.getTime() < t) continue;
    if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') continue;
    consider({ role: 'passenger', ride, booking });
  }
  for (const ride of asDriver) {
    if (ride.status !== 'OPEN' || ride.departureAt.getTime() < t) continue;
    consider({ role: 'driver', ride });
  }
  return best;
}

/**
 * Passagers dont on affiche le point de RDV convenu sur la carte « Prochain trajet » :
 * moi (passager), ou les passagers CONFIRMÉS du trajet (conducteur ; liste vide tant qu'elle n'est pas chargée).
 */
export function meetingPassengerIds(trip: NextTrip | null, myId: string, driverBookings: ReadonlyArray<Booking> | undefined): string[] {
  if (!trip) return [];
  if (trip.role === 'passenger') return [myId];
  return (driverBookings ?? []).filter((b) => b.status === 'CONFIRMED').map((b) => b.passengerId);
}

/**
 * L'utilisateur est-il conducteur ? (consommation renseignée, trajet déjà publié, ou demandes en
 * attente sur ses trajets). Conditionne l'affichage du bloc « Demandes à traiter » de l'accueil.
 */
export function isDriverUser(input: { consumptionLPer100: number | null | undefined; hasPublishedRides: boolean; pendingRequests?: number }): boolean {
  return (input.consumptionLPer100 ?? 0) > 0 || input.hasPublishedRides || (input.pendingRequests ?? 0) > 0;
}

/** Trajets disponibles à mettre en avant : places libres (ou déjà demandés), hors refus ; ordre du service conservé. */
export function pickNearbyRides(results: ReadonlyArray<RideSearchResult>, count = 3): RideSearchResult[] {
  return results
    .filter((r) => {
      const st = r.myBooking?.status;
      if (st === 'REJECTED') return false;
      if (st === 'PENDING' || st === 'CONFIRMED') return true;
      return r.ride.seatsTaken < r.ride.seatsTotal;
    })
    .slice(0, count);
}

/** Salutation selon l'heure de Paris : « Bonjour » de 5 h à 17 h 59, « Bonsoir » sinon. */
export function greeting(firstName: string, now: Date = new Date()): string {
  const { hour } = getParisParts(now);
  const word = hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir';
  const name = firstName.trim();
  return name ? `${word} ${name}` : word;
}

/** « dans 25 min », « dans 3 h », « demain », « dans 4 jours » — délai lisible avant un départ. */
export function relativeDeparture(departureAt: Date, now: Date = new Date()): string {
  const minutes = Math.round((departureAt.getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return 'maintenant';
  if (minutes < 60) return `dans ${minutes} min`;
  const hours = Math.round(minutes / 60);
  const p = getParisParts(now);
  const d = getParisParts(departureAt);
  const dayDiff = Math.round((Date.UTC(d.year, d.month - 1, d.day) - Date.UTC(p.year, p.month - 1, p.day)) / 86_400_000);
  if (dayDiff === 0) return `dans ${hours} h`;
  if (dayDiff === 1) return 'demain';
  return `dans ${dayDiff} jours`;
}

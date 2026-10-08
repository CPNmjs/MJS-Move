/**
 * Logique d'affichage PURE de l'espace conducteur (« Mes trajets »).
 * Les montants viennent exclusivement de `@/domain/pricing` et du snapshot / des parts figées.
 */
import type { Booking, Ride } from '@/domain/types';
import { calculatePassengerShare, estimateShareForNewPassenger } from '@/domain/pricing';
import { bookingCoefficientBasis, formatCoefficientPercent } from '@/features/rides/rideDetailModel';

export interface GroupedBookings {
  /** Demandes à traiter, plus anciennes d'abord. */
  pending: Booking[];
  /** Passagers confirmés (ordre alphabétique). */
  confirmed: Booking[];
  /** Refusées / annulées (plus récentes d'abord). */
  closed: Booking[];
}

export function groupBookings(bookings: ReadonlyArray<Booking>): GroupedBookings {
  const pending: Booking[] = [];
  const confirmed: Booking[] = [];
  const closed: Booking[] = [];
  for (const b of bookings) {
    if (b.status === 'PENDING') pending.push(b);
    else if (b.status === 'CONFIRMED') confirmed.push(b);
    else closed.push(b);
  }
  pending.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  confirmed.sort((a, b) => a.passengerName.localeCompare(b.passengerName, 'fr'));
  closed.sort((a, b) => (b.decidedAt ?? b.createdAt).getTime() - (a.decidedAt ?? a.createdAt).getTime());
  return { pending, confirmed, closed };
}

export interface ShareInfo {
  cents: number;
  kind: 'estimated' | 'final';
  /** Libellé court pour l'interface. */
  label: string;
}

/**
 * Part d'un passager vue par le conducteur :
 * - trajet clôturé : part figée (`finalShares`) ;
 * - passager confirmé : coût / passagers confirmés × coefficient (estimation courante) ;
 * - demande en attente : part s'il était accepté (seatsTaken + 1, §22).
 * null pour une réservation refusée / annulée ou un trajet annulé.
 */
export function bookingShare(ride: Ride, booking: Booking): ShareInfo | null {
  if (ride.status === 'COMPLETED') {
    const cents = ride.finalShares?.[booking.id];
    return cents === undefined ? null : { cents, kind: 'final', label: 'Part finale' };
  }
  if (ride.status !== 'OPEN') return null;
  if (booking.status === 'CONFIRMED') {
    const cents = calculatePassengerShare(
      ride.snapshot.calculatedTripCostCents,
      Math.max(1, ride.seatsTaken),
      booking.coefficient,
      ride.snapshot.rounding,
    );
    return { cents, kind: 'estimated', label: 'Part estimée' };
  }
  if (booking.status === 'PENDING') {
    return { cents: estimateShareForNewPassenger(ride, booking.coefficient), kind: 'estimated', label: 'Part si acceptée' };
  }
  return null;
}

export function isFull(ride: Pick<Ride, 'seatsTaken' | 'seatsTotal'>): boolean {
  return ride.seatsTaken >= ride.seatsTotal;
}

export function isDepartureInFuture(ride: Pick<Ride, 'departureAt'>, now: Date = new Date()): boolean {
  return ride.departureAt.getTime() > now.getTime();
}

/** Actions conducteur disponibles selon le statut du trajet. */
export function rideActions(ride: Pick<Ride, 'status'>): { canDecide: boolean; canEditToll: boolean; canCancel: boolean; canComplete: boolean } {
  const open = ride.status === 'OPEN';
  return { canDecide: open, canEditToll: open, canCancel: open, canComplete: open };
}

export interface FinalShareLine {
  bookingId: string;
  passengerName: string;
  passengerInitials: string;
  cents: number;
}

/** Parts finales figées à la clôture, associées aux passagers (ordre alphabétique) + total. */
export function finalShareLines(ride: Ride, bookings: ReadonlyArray<Booking>): { lines: FinalShareLine[]; totalCents: number } {
  const shares = ride.finalShares ?? {};
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const lines: FinalShareLine[] = Object.entries(shares).map(([bookingId, cents]) => {
    const b = byId.get(bookingId);
    return {
      bookingId,
      passengerName: b?.passengerName ?? 'Passager',
      passengerInitials: b?.passengerInitials ?? '?',
      cents,
    };
  });
  lines.sort((a, b) => a.passengerName.localeCompare(b.passengerName, 'fr'));
  return { lines, totalCents: lines.reduce((s, l) => s + l.cents, 0) };
}

/** Trajets ouverts ayant des demandes en attente, les plus proches d'abord (dédoublonnés). */
export function ridesWithPendingRequests(...lists: ReadonlyArray<ReadonlyArray<Ride>>): Ride[] {
  const map = new Map<string, Ride>();
  for (const list of lists) for (const r of list) if (r.status === 'OPEN' && r.pendingCount > 0) map.set(r.id, r);
  return [...map.values()].sort((a, b) => a.departureAt.getTime() - b.departureAt.getTime());
}

/** Trajets passés encore ouverts : à clôturer. */
export function ridesToClose(rides: ReadonlyArray<Ride>, now: Date = new Date()): Ride[] {
  return rides.filter((r) => r.status === 'OPEN' && r.departureAt.getTime() <= now.getTime());
}

/**
 * Répartit les trajets du conducteur entre les onglets :
 * - « À venir » = trajets OPEN au départ futur (requête `upcoming: true` filtrée) ;
 * - « Historique » = trajets terminés / annulés au départ futur (clôturés ou annulés en avance,
 *   plus récents d'abord) puis la liste des départs passés (tous statuts, ordre du service).
 */
export function splitDriverRides(upcomingRaw: ReadonlyArray<Ride>, pastRaw: ReadonlyArray<Ride>): { upcoming: Ride[]; history: Ride[] } {
  const upcoming = upcomingRaw.filter((r) => r.status === 'OPEN');
  const closedEarly = upcomingRaw
    .filter((r) => r.status !== 'OPEN')
    .sort((a, b) => b.departureAt.getTime() - a.departureAt.getTime());
  return { upcoming, history: appendUnique(closedEarly, pastRaw) };
}

/** Ajoute une page à une liste existante sans doublon (ordre conservé). */
export function appendUnique<T extends { id: string }>(existing: ReadonlyArray<T>, page: ReadonlyArray<T>): T[] {
  const seen = new Set(existing.map((x) => x.id));
  return [...existing, ...page.filter((x) => !seen.has(x.id))];
}

/**
 * Mention du coefficient d'un passager vue par le conducteur : pourcentage + base du calcul
 * (« 75 % · depuis le point de RDV » / « 100 % · depuis le domicile » ; anciens docs → domicile).
 */
export function coefficientMention(booking: Pick<Booking, 'coefficient' | 'coefficientBasis'>): { percent: string; basis: string } {
  return {
    percent: formatCoefficientPercent(booking.coefficient),
    basis: bookingCoefficientBasis(booking) === 'MEETING_POINT' ? 'depuis le point de RDV' : 'depuis le domicile',
  };
}

/**
 * Un point de RDV convenu a-t-il changé pour un passager déjà connu ? (passengerId → messageId du point
 * accepté, null : aucun). Les passagers nouvellement apparus / disparus ne comptent pas. Sert à recharger
 * les réservations dont le coefficient vient d'être recalculé côté serveur.
 */
export function agreedPointChanged(prev: ReadonlyMap<string, string | null>, next: ReadonlyMap<string, string | null>): boolean {
  for (const [pid, id] of next) if (prev.has(pid) && prev.get(pid) !== id) return true;
  return false;
}

/** Coefficient affiché (« 0,75 »). */
export function formatCoefficient(c: number): string {
  return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(c) ? c : 0);
}

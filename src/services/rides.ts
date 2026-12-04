/**
 * Trajets : publication (snapshot figé §18), recherche (§10), clôture (§23).
 *
 * Champs techniques stockés en plus du type `Ride` (non exposés) :
 * - `passengerKm` (écrit à la clôture) = roadDistanceKm × passagers confirmés — permet un agrégat
 *   `sum()` pour l'indicateur CO₂ du dashboard admin sans lecture massive.
 */
import {
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { haversineKm, roundLocation } from '../domain/geo';
import {
  buildRideSnapshot,
  coefficientFromPickup,
  computeFinalShares,
  estimateShareForNewPassenger,
  withUpdatedToll,
} from '../domain/pricing';
import { toDayKey } from '../domain/recurrence';
import { plural } from '../domain/format';
import { appendAudit } from './audit';
import { AppError, type RideSearchResult, type RideService } from './contracts';
import {
  colRef,
  COL,
  docRef,
  getCurrentUser,
  guard,
  isCursor,
  PAGE_SIZE,
  requireUid,
  shortName,
  toBooking,
  toPage,
  toRide,
} from './internal';
import { validAddress } from './profile';
import { settingsService } from './settings';
import type { Booking, Ride } from '../domain/types';

export const MAX_SEATS = 8;
export const MAX_OCCURRENCES = 60;
const SEARCH_LIMIT = 100;
/** En deçà de cette distance (km) du domicile, le départ est considéré "domicile" → libellé = commune seulement. */
const HOME_RADIUS_KM = 0.2;

/** Libellé public du trajet, ex. "Annemasse → MJS". */
export function rideLabel(ride: Pick<Ride, 'departure' | 'destination'>): string {
  const to = ride.destination.isMjs ? 'MJS' : ride.destination.city || ride.destination.label;
  return `${ride.departure.city || ride.departure.label} → ${to}`;
}

export const rideService: RideService = {
  async publishRides(draft) {
    const uid = requireUid();
    if (!validAddress(draft.departure) || !validAddress(draft.destination)) {
      throw new AppError('INVALID_ADDRESS', 'Adresse de départ ou de destination invalide.');
    }
    const dates = [...draft.departureDates].sort((a, b) => a.getTime() - b.getTime());
    if (dates.length === 0) throw new AppError('NOT_ALLOWED', 'Choisissez au moins une date de départ.');
    if (dates.length > MAX_OCCURRENCES) {
      throw new AppError('NOT_ALLOWED', `Au maximum ${MAX_OCCURRENCES} occurrences par publication.`);
    }
    if (dates.some((d) => Number.isNaN(d.getTime()) || d.getTime() < Date.now() - 5 * 60_000)) {
      throw new AppError('NOT_ALLOWED', 'Une date de départ est dans le passé.');
    }
    const seats = Math.round(draft.seatsTotal);
    if (!Number.isFinite(seats) || seats < 1 || seats > MAX_SEATS) {
      throw new AppError('NOT_ALLOWED', `Nombre de places invalide (1 à ${MAX_SEATS}).`);
    }
    if (!Number.isFinite(draft.roadDistanceKm) || draft.roadDistanceKm <= 0) {
      throw new AppError('ROUTING_UNAVAILABLE', 'Distance routière inconnue : recalculez le trajet.');
    }
    const tollCents = Math.max(0, Math.round(Number.isFinite(draft.tollCents) ? draft.tollCents : 0));

    return guard(async () => {
      const [user, settings] = await Promise.all([getCurrentUser(), settingsService.getSettings()]);
      const consumption = user.vehicle.consumptionLPer100;
      if (consumption === null || !(consumption > 0)) {
        throw new AppError('MISSING_VEHICLE', 'Renseignez la consommation de votre véhicule dans votre profil.');
      }
      if (user.vehicle.maxPassengers !== null && seats > user.vehicle.maxPassengers) {
        throw new AppError('NOT_ALLOWED', `Votre véhicule est limité à ${user.vehicle.maxPassengers} ${plural(user.vehicle.maxPassengers, 'passager', 'passagers')}.`);
      }
      const snapshot = buildRideSnapshot({
        settings,
        vehicle: user.vehicle,
        roadDistanceKm: draft.roadDistanceKm,
        distanceSource: draft.distanceSource,
        tollCents,
      });

      const dep = draft.departure;
      const isHome =
        !!user.homeAddress && haversineKm(user.homeAddress.location, dep.location) <= HOME_RADIUS_KM;
      const departure = {
        // Confidentialité : un départ depuis le domicile n'expose que la commune.
        label: isHome ? dep.city || dep.label : dep.label,
        city: dep.city,
        location: roundLocation(dep.location, 3),
      };
      const destination = {
        label: draft.destination.label,
        city: draft.destination.city,
        location: { lat: draft.destination.location.lat, lng: draft.destination.location.lng },
        isMjs: draft.destinationIsMjs,
      };
      const recurrenceGroupId = dates.length > 1 ? doc(colRef(COL.rides)).id : null;

      const batch = writeBatch(db);
      const ids: string[] = [];
      for (const date of dates) {
        const ref = doc(colRef(COL.rides));
        ids.push(ref.id);
        batch.set(ref, {
          driverId: uid,
          driverName: shortName(user.firstName, user.lastName),
          driverInitials: `${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase(),
          vehicleLabel: user.vehicle.label,
          departure,
          destination,
          departureAt: Timestamp.fromDate(date),
          dayKey: toDayKey(date),
          seatsTotal: seats,
          seatsTaken: 0,
          pendingCount: 0,
          snapshot: { ...snapshot },
          status: 'OPEN',
          recurrenceGroupId,
          finalShares: null,
          createdAt: serverTimestamp(),
          completedAt: null,
          cancelledAt: null,
        });
      }
      batch.update(docRef(COL.users, uid), { lastTollCents: tollCents });
      await batch.commit();
      return ids;
    });
  },

  async getRide(rideId) {
    return guard(async () => {
      const snap = await getDoc(docRef(COL.rides, rideId));
      return snap.exists() ? toRide(snap) : null;
    });
  },

  async searchRides({ fromDate, toDate, destinationIsMjsOnly }) {
    const uid = requireUid();
    return guard(async () => {
      const user = await getCurrentUser();
      const home = user.homeAddress;
      if (!home) throw new AppError('INVALID_ADDRESS', 'Renseignez votre adresse personnelle pour rechercher un trajet.');

      const ridesQ = query(
        colRef(COL.rides),
        where('status', '==', 'OPEN'),
        where('departureAt', '>=', Timestamp.fromDate(fromDate)),
        where('departureAt', '<=', Timestamp.fromDate(toDate)),
        orderBy('departureAt', 'asc'),
        limit(SEARCH_LIMIT),
      );
      const myBookingsQ = query(
        colRef(COL.bookings),
        where('passengerId', '==', uid),
        where('rideDepartureAt', '>=', Timestamp.fromDate(fromDate)),
        where('rideDepartureAt', '<=', Timestamp.fromDate(toDate)),
      );
      const [ridesSnap, bookingsSnap] = await Promise.all([getDocs(ridesQ), getDocs(myBookingsQ)]);
      const myBookings = new Map<string, Booking>();
      for (const s of bookingsSnap.docs) {
        const b = toBooking(s);
        myBookings.set(b.rideId, b);
      }

      const results: RideSearchResult[] = [];
      for (const s of ridesSnap.docs) {
        const ride = toRide(s);
        if (ride.driverId === uid) continue;
        if (destinationIsMjsOnly && !ride.destination.isMjs) continue;
        // Demande en cours (PENDING/CONFIRMED) : son coefficient fait foi (recalculé depuis le point de RDV convenu
        // à chaque acceptation) ; sinon estimation depuis le domicile. Les conversations ne sont PAS lues ici
        // (1 lecture par trajet listé) : un point convenu sans demande n'est pris en compte qu'à la demande.
        const myBooking = myBookings.get(ride.id) ?? null;
        const active = myBooking && (myBooking.status === 'PENDING' || myBooking.status === 'CONFIRMED');
        const coefficient = active ? myBooking.coefficient : coefficientFromPickup(home.location, ride);
        results.push({
          ride,
          distanceKm: haversineKm(home.location, ride.departure.location),
          coefficient,
          estimatedShareCents: estimateShareForNewPassenger(ride, coefficient),
          myBooking,
        });
      }
      results.sort((a, b) => a.distanceKm - b.distanceKm || a.ride.departureAt.getTime() - b.ride.departureAt.getTime());
      return results;
    });
  },

  async listMyRidesAsDriver({ upcoming, cursor }) {
    const uid = requireUid();
    return guard(async () => {
      const now = Timestamp.now();
      const constraints: QueryConstraint[] = [
        where('driverId', '==', uid),
        upcoming ? where('departureAt', '>=', now) : where('departureAt', '<', now),
        orderBy('departureAt', upcoming ? 'asc' : 'desc'),
      ];
      if (isCursor(cursor)) constraints.push(startAfter(cursor));
      constraints.push(limit(PAGE_SIZE));
      const snap = await getDocs(query(colRef(COL.rides), ...constraints));
      return toPage(snap.docs, toRide);
    });
  },

  async updateRideToll(rideId, tollCents) {
    const uid = requireUid();
    const toll = Math.max(0, Math.round(Number.isFinite(tollCents) ? tollCents : 0));
    await guard(async () => {
      const [rideSnap, settings] = await Promise.all([
        getDoc(docRef(COL.rides, rideId)),
        settingsService.getSettings(),
      ]);
      if (!rideSnap.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
      const ride = toRide(rideSnap);
      if (ride.driverId !== uid) throw new AppError('NOT_ALLOWED', 'Seul le conducteur peut modifier ce trajet.');
      if (ride.status !== 'OPEN') throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert.");
      if (ride.seatsTaken > 0) {
        throw new AppError('NOT_ALLOWED', 'Le péage ne peut plus être modifié : des passagers ont déjà été acceptés.');
      }
      const snapshot = withUpdatedToll(ride.snapshot, settings.includeToll ? toll : 0);
      const batch = writeBatch(db);
      batch.update(docRef(COL.rides, rideId), { snapshot: { ...snapshot } });
      batch.update(docRef(COL.users, uid), { lastTollCents: toll });
      await batch.commit();
    });
  },

  async cancelRide(rideId) {
    const uid = requireUid();
    await guard(async () => {
      const me = await getCurrentUser();
      const pre = await getDoc(docRef(COL.rides, rideId));
      if (!pre.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
      const preRide = toRide(pre);
      if (preRide.driverId !== uid && me.role !== 'ADMIN') {
        throw new AppError('NOT_ALLOWED', 'Seul le conducteur peut annuler ce trajet.');
      }
      const bookingsSnap = await getDocs(
        query(colRef(COL.bookings), where('rideId', '==', rideId), where('driverId', '==', preRide.driverId)),
      );
      await runTransaction(db, async (tx) => {
        const rideSnap = await tx.get(docRef(COL.rides, rideId));
        if (!rideSnap.exists() || toRide(rideSnap).status !== 'OPEN') {
          throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert.");
        }
        const active: string[] = [];
        for (const b of bookingsSnap.docs) {
          const fresh = await tx.get(b.ref);
          const st = fresh.data()?.status;
          if (st === 'PENDING' || st === 'CONFIRMED') active.push(fresh.id);
        }
        tx.update(docRef(COL.rides, rideId), {
          status: 'CANCELLED',
          cancelledAt: serverTimestamp(),
          pendingCount: 0,
        });
        for (const id of active) {
          tx.update(docRef(COL.bookings, id), { status: 'CANCELLED', decidedAt: serverTimestamp() });
        }
        appendAudit(tx, {
          action: 'RIDE_CANCELLED',
          actorId: uid,
          targetId: rideId,
          details: { bookingsCancelled: active.length, byAdmin: preRide.driverId !== uid },
        });
      });
    });
  },

  async completeRide(rideId) {
    const uid = requireUid();
    await guard(async () => {
      const bookingsSnap = await getDocs(
        query(colRef(COL.bookings), where('rideId', '==', rideId), where('driverId', '==', uid)),
      );
      await runTransaction(db, async (tx) => {
        const rideRef = docRef(COL.rides, rideId);
        const rideSnap = await tx.get(rideRef);
        if (!rideSnap.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
        const ride = toRide(rideSnap);
        if (ride.driverId !== uid) throw new AppError('NOT_ALLOWED', 'Seul le conducteur peut clôturer ce trajet.');
        if (ride.status !== 'OPEN') throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert.");

        const confirmed: Booking[] = [];
        const pending: string[] = [];
        for (const b of bookingsSnap.docs) {
          const fresh = await tx.get(b.ref);
          if (!fresh.exists()) continue;
          const booking = toBooking(fresh);
          if (booking.status === 'CONFIRMED') confirmed.push(booking);
          else if (booking.status === 'PENDING') pending.push(booking.id);
        }
        if (confirmed.length !== ride.seatsTaken) {
          throw new AppError('UNKNOWN', 'La liste des passagers a changé entre-temps, veuillez réessayer.');
        }
        const shares = computeFinalShares(ride, confirmed);
        tx.update(rideRef, {
          status: 'COMPLETED',
          completedAt: serverTimestamp(),
          finalShares: shares,
          pendingCount: 0,
          passengerKm: Math.round(ride.snapshot.roadDistanceKm * confirmed.length * 10) / 10,
        });
        for (const id of pending) {
          tx.update(docRef(COL.bookings, id), { status: 'CANCELLED', decidedAt: serverTimestamp() });
        }
        const label = rideLabel(ride);
        for (const b of confirmed) {
          tx.set(docRef(COL.payments, b.id), {
            rideId,
            bookingId: b.id,
            driverId: uid,
            passengerId: b.passengerId,
            driverName: ride.driverName,
            passengerName: b.passengerName,
            rideDate: Timestamp.fromDate(ride.departureAt),
            rideLabel: label,
            amountCents: shares[b.id] ?? 0,
            status: 'PENDING',
            createdAt: serverTimestamp(),
            receivedAt: null,
            cancelledAt: null,
          });
        }
        const total = Object.values(shares).reduce((s, v) => s + v, 0);
        appendAudit(tx, {
          action: 'RIDE_COMPLETED',
          actorId: uid,
          targetId: rideId,
          details: { passengers: confirmed.length, totalCents: total, tripCostCents: ride.snapshot.calculatedTripCostCents },
        });
      });
    });
  },
};

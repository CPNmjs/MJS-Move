/**
 * Réservations (§11) — validation par le conducteur, transactions anti-doublon / anti-surbooking.
 * Id déterministe : `bookings/${rideId}_${passengerId}`.
 *
 * Champ technique stocké en plus du type `Booking` : `rideDepartureAt` (copie de `ride.departureAt`)
 * pour lister "mes réservations à venir/passées" et rattacher `myBooking` à la recherche
 * sans lire tous les trajets.
 */
import {
  doc,
  documentId,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Transaction,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { haversineKm } from '../domain/geo';
import { coefficientFromPickup } from '../domain/pricing';
import { appendAudit } from './audit';
import { AppError, type BookingService } from './contracts';
import {
  bookingIdFor,
  chunk,
  COL,
  colRef,
  docRef,
  fullName,
  getCurrentUser,
  guard,
  initialsOf,
  requireUid,
  toBooking,
  toRide,
} from './internal';
import type { Booking, GeoPoint, Ride } from '../domain/types';

const MY_BOOKINGS_LIMIT = 50;
/** Délai après un changement de domicile avant de réserver sur la base du domicile (miroir de homeAddressSettled). */
const HOME_CHANGE_DELAY_MS = 24 * 3600_000;
/** Collection de la messagerie (cf. chat.ts ; dupliqué pour éviter un import circulaire). */
const CONVERSATIONS_COL = 'conversations';

/** Décision du conducteur sur une réservation (accept / reject). */
async function decide(bookingId: string, decision: 'CONFIRMED' | 'REJECTED'): Promise<void> {
  const uid = requireUid();
  await guard(() =>
    runTransaction(db, async (tx) => {
      const bookingRef = docRef(COL.bookings, bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new AppError('NOT_ALLOWED', 'Demande introuvable.');
      const booking = toBooking(bookingSnap);
      if (booking.driverId !== uid) throw new AppError('NOT_ALLOWED', 'Seul le conducteur peut décider.');
      const rideRef = docRef(COL.rides, booking.rideId);
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
      const ride = toRide(rideSnap);
      if (ride.status !== 'OPEN') throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert.");

      let seatsTaken = ride.seatsTaken;
      let pendingCount = ride.pendingCount;
      if (decision === 'CONFIRMED') {
        if (booking.status !== 'PENDING') throw new AppError('NOT_ALLOWED', "Cette demande n'est plus en attente.");
        if (ride.seatsTaken >= ride.seatsTotal) throw new AppError('RIDE_FULL', 'Plus aucune place disponible sur ce trajet.');
        seatsTaken += 1;
        pendingCount -= 1;
      } else if (booking.status === 'PENDING') {
        pendingCount -= 1;
      } else if (booking.status === 'CONFIRMED') {
        seatsTaken -= 1;
      } else {
        throw new AppError('NOT_ALLOWED', 'Cette demande a déjà été traitée.');
      }

      tx.update(bookingRef, { status: decision, decidedAt: serverTimestamp() });
      // lastDecisionId : les rules lient la variation des compteurs à CETTE réservation (cf. driverCounterUpdate).
      tx.update(rideRef, {
        seatsTaken: Math.max(0, seatsTaken),
        pendingCount: Math.max(0, pendingCount),
        lastDecisionId: bookingId,
      });
      appendAudit(tx, {
        action: decision === 'CONFIRMED' ? 'BOOKING_ACCEPTED' : 'BOOKING_REJECTED',
        actorId: uid,
        targetId: bookingId,
        details: { rideId: booking.rideId, passengerId: booking.passengerId, previousStatus: booking.status },
      });
    }),
  );
}

/**
 * Position du point de RDV convenu de la conversation `conversationId` (= id du booking), lue dans la
 * transaction. Conversation absente, illisible ou sans accord → null (le domicile s'applique).
 * Les valeurs stockées sont renvoyées telles quelles (les rules recalculent depuis les mêmes).
 */
async function readAgreedLocation(tx: Transaction, conversationId: string): Promise<GeoPoint | null> {
  try {
    const snap = await tx.get(doc(db, CONVERSATIONS_COL, conversationId));
    if (!snap.exists()) return null;
    const a = snap.data().agreedMeetingPoint as { location?: { lat?: unknown; lng?: unknown } } | null | undefined;
    const lat = a?.location?.lat;
    const lng = a?.location?.lng;
    return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : null;
  } catch {
    return null;
  }
}

/** Récupère des trajets par id (requêtes `in` par paquets de 30). */
async function fetchRides(ids: string[]): Promise<Map<string, Ride>> {
  const map = new Map<string, Ride>();
  const unique = [...new Set(ids)];
  for (const part of chunk(unique, 30)) {
    const snap = await getDocs(query(colRef(COL.rides), where(documentId(), 'in', part)));
    for (const s of snap.docs) map.set(s.id, toRide(s));
  }
  return map;
}

export const bookingService: BookingService = {
  async requestSeat(rideId) {
    const uid = requireUid();
    await guard(async () => {
      const me = await getCurrentUser();
      const home = me.homeAddress;
      if (!home) throw new AppError('INVALID_ADDRESS', 'Renseignez votre adresse personnelle avant de réserver.');
      await runTransaction(db, async (tx) => {
        const rideRef = docRef(COL.rides, rideId);
        const bookingRef = docRef(COL.bookings, bookingIdFor(rideId, uid));
        const rideSnap = await tx.get(rideRef);
        const bookingSnap = await tx.get(bookingRef);
        if (!rideSnap.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
        const ride = toRide(rideSnap);
        if (ride.driverId === uid) throw new AppError('NOT_ALLOWED', 'Vous ne pouvez pas réserver votre propre trajet.');
        if (ride.status !== 'OPEN' || ride.departureAt.getTime() < Date.now()) {
          throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert aux réservations.");
        }
        if (bookingSnap.exists()) {
          const st = bookingSnap.data().status;
          if (st === 'PENDING' || st === 'CONFIRMED') {
            throw new AppError('ALREADY_REQUESTED', 'Vous avez déjà demandé une place sur ce trajet.');
          }
        }
        if (ride.seatsTaken >= ride.seatsTotal) throw new AppError('RIDE_FULL', 'Ce trajet est complet.');

        // Prise en charge (§20) : point de RDV convenu s'il existe, sinon domicile.
        const agreed = await readAgreedLocation(tx, bookingIdFor(rideId, uid));
        const coefficientBasis = agreed ? 'MEETING_POINT' : 'HOME';
        const changedAt = me.homeAddressUpdatedAt?.getTime();
        if (!agreed && changedAt !== undefined && Date.now() - changedAt < HOME_CHANGE_DELAY_MS) {
          throw new AppError(
            'NOT_ALLOWED',
            'Vous avez changé d’adresse récemment : vous pourrez réserver 24 h après ce changement (ou convenez d’un point de rendez-vous avec le conducteur).',
          );
        }
        const coefficient = coefficientFromPickup(agreed ?? home.location, ride);
        tx.set(bookingRef, {
          rideId,
          driverId: ride.driverId,
          passengerId: uid,
          passengerName: fullName(me.firstName, me.lastName),
          passengerInitials: initialsOf(me.firstName, me.lastName),
          passengerCity: home.city,
          distanceToDepartureKm: Math.round(haversineKm(home.location, ride.departure.location) * 100) / 100,
          coefficient,
          coefficientBasis,
          status: 'PENDING',
          createdAt: serverTimestamp(),
          decidedAt: null,
          rideDepartureAt: Timestamp.fromDate(ride.departureAt),
        });
        tx.update(rideRef, { pendingCount: ride.pendingCount + 1 });
      });
    });
  },

  async cancelMyBooking(rideId) {
    const uid = requireUid();
    await guard(() =>
      runTransaction(db, async (tx) => {
        const rideRef = docRef(COL.rides, rideId);
        const bookingRef = docRef(COL.bookings, bookingIdFor(rideId, uid));
        const rideSnap = await tx.get(rideRef);
        const bookingSnap = await tx.get(bookingRef);
        if (!rideSnap.exists() || !bookingSnap.exists()) throw new AppError('NOT_ALLOWED', 'Réservation introuvable.');
        const ride = toRide(rideSnap);
        const booking = toBooking(bookingSnap);
        if (ride.status !== 'OPEN') throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert.");
        if (booking.status === 'PENDING') {
          tx.update(rideRef, { pendingCount: Math.max(0, ride.pendingCount - 1) });
        } else if (booking.status === 'CONFIRMED') {
          if (ride.departureAt.getTime() <= Date.now()) {
            throw new AppError('NOT_ALLOWED', 'Le trajet a déjà eu lieu : la réservation ne peut plus être annulée.');
          }
          tx.update(rideRef, { seatsTaken: Math.max(0, ride.seatsTaken - 1) });
        } else {
          throw new AppError('NOT_ALLOWED', 'Cette réservation est déjà close.');
        }
        tx.update(bookingRef, { status: 'CANCELLED', decidedAt: serverTimestamp() });
      }),
    );
  },

  acceptBooking: (bookingId) => decide(bookingId, 'CONFIRMED'),
  rejectBooking: (bookingId) => decide(bookingId, 'REJECTED'),

  async listBookingsForRide(rideId) {
    const uid = requireUid();
    return guard(async () => {
      const snap = await getDocs(
        query(colRef(COL.bookings), where('rideId', '==', rideId), where('driverId', '==', uid)),
      );
      return snap.docs.map(toBooking).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    });
  },

  async listMyBookings({ upcoming }) {
    const uid = requireUid();
    return guard(async () => {
      const now = Timestamp.now();
      const snap = await getDocs(
        query(
          colRef(COL.bookings),
          where('passengerId', '==', uid),
          upcoming ? where('rideDepartureAt', '>=', now) : where('rideDepartureAt', '<', now),
          orderBy('rideDepartureAt', upcoming ? 'asc' : 'desc'),
          limit(MY_BOOKINGS_LIMIT),
        ),
      );
      const bookings: Booking[] = snap.docs.map(toBooking);
      const rides = await fetchRides(bookings.map((b) => b.rideId));
      const out: Array<{ booking: Booking; ride: Ride }> = [];
      for (const booking of bookings) {
        const ride = rides.get(booking.rideId);
        if (ride) out.push({ booking, ride });
      }
      return out;
    });
  },

  async countPendingRequestsForMe() {
    const uid = requireUid();
    return guard(async () => {
      const agg = await getCountFromServer(
        query(colRef(COL.bookings), where('driverId', '==', uid), where('status', '==', 'PENDING')),
      );
      return agg.data().count;
    });
  },
};

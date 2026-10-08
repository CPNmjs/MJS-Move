import { useEffect, useState } from 'react';
import type { BookingStatus, RideStatus } from '@/domain/types';
import { bookingService, rideService, type Conversation } from '@/services';
import { participationRecalcNotice } from './meetingPointModel';

interface Ctx {
  key: string;
  rideStatus: RideStatus | null;
  bookingStatus: BookingStatus | null;
}

/**
 * Ligne « Participation recalculée depuis ce point » du bandeau RDV convenu (null : rien à afficher).
 * Lecture ponctuelle (une fois par point accepté, uniquement s'il y en a un) du statut du trajet et de la
 * réservation du passager ; une erreur → rien d'affiché, jamais bloquant.
 */
export function useParticipationRecalc(conversation: Conversation | null | undefined, myId: string): string | null {
  const agreedId = conversation?.agreedMeetingPoint?.messageId ?? null;
  const key = conversation && agreedId ? `${conversation.id}|${agreedId}` : '';
  const [ctx, setCtx] = useState<Ctx | null>(null);

  const rideId = conversation?.rideId ?? '';
  const passengerId = conversation?.passengerId ?? '';
  const asDriver = conversation?.driverId === myId;
  const upcoming = conversation ? conversation.rideDepartureAt.getTime() >= Date.now() : true;

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const load = async (): Promise<Omit<Ctx, 'key'>> => {
      if (asDriver) {
        const [ride, bookings] = await Promise.all([rideService.getRide(rideId), bookingService.listBookingsForRide(rideId)]);
        const b = bookings.find((x) => x.passengerId === passengerId) ?? null;
        return { rideStatus: ride?.status ?? null, bookingStatus: b?.status ?? null };
      }
      const mine = await bookingService.listMyBookings({ upcoming });
      const hit = mine.find((x) => x.booking.rideId === rideId) ?? null;
      return { rideStatus: hit?.ride.status ?? null, bookingStatus: hit?.booking.status ?? null };
    };
    load().then(
      (v) => {
        if (alive) setCtx({ key, ...v });
      },
      () => {
        if (alive) setCtx({ key, rideStatus: null, bookingStatus: null });
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume conversation + point accepté
  }, [key]);

  if (!key || ctx?.key !== key) return null;
  return participationRecalcNotice({ hasAgreedPoint: true, rideStatus: ctx.rideStatus, bookingStatus: ctx.bookingStatus });
}

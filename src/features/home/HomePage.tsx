/**
 * Accueil (§35) : prochain trajet, demandes en attente, paiement dû, trajets disponibles proches,
 * et les deux actions principales (trouver / proposer un trajet).
 * Chaque bloc charge ses données indépendamment : une erreur n'empêche pas d'afficher le reste.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { formatDate, formatMoney, plural } from '@/domain/format';
import { bookingService, isUnread, paymentService, rideService } from '@/services';
import { interlocutorOf } from '@/features/messages/chatModel';
import { useConversations } from '@/features/messages/conversationsContext';
import { nextTripMeetingSummary } from '@/features/messages/meetingPointModel';
import { useAgreedMeetingPoints } from '@/features/messages/useAgreedMeetingPoints';
import {
  Badge,
  ButtonLink,
  cardClasses,
  cn,
  EmptyState,
  Icon,
  PageHeader,
  RideCard,
  Section,
  SkeletonCard,
  SkeletonList,
  StatCard,
} from '@/ui';
import { LoadErrorState, OfflineNotice } from '@/features/rides/feedback';
import { listedShareCents } from '@/features/rides/rideDetailModel';
import { addDaysToDayKey, endOfParisDay } from '@/features/rides/searchPeriod';
import { useAsyncData } from '@/features/rides/useAsyncData';
import { toDayKey } from '@/domain/recurrence';
import { greeting, isDriverUser, meetingPassengerIds, pickNearbyRides, pickNextTrip, relativeDeparture, type NextTrip } from './homeModel';

const NEARBY_DAYS = 7;

/** « RDV 07:05 · lieu » sous la carte du prochain trajet (si un point est convenu). */
function MeetingLine({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="flex items-center gap-1.5 text-sm font-medium text-success-ink">
      <Icon name="map-pin" size={15} className="shrink-0" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

function NextTripBlock({ trip, meeting }: { trip: NextTrip; meeting: string | null }) {
  const when = relativeDeparture(trip.ride.departureAt);
  if (trip.role === 'driver') {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="ink" icon="car">
            Vous conduisez
          </Badge>
          <span className="text-sm text-muted">Départ {when}</span>
        </div>
        <RideCard ride={trip.ride} perspective="driver" to={`/my-rides/${trip.ride.id}`} />
        <MeetingLine text={meeting} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral" icon="seat">
          Passager
        </Badge>
        <span className="text-sm text-muted">Départ {when}</span>
      </div>
      <RideCard ride={trip.ride} bookingStatus={trip.booking.status} to={`/rides/${trip.ride.id}`} />
      <MeetingLine text={meeting} />
    </div>
  );
}

export default function HomePage() {
  const user = useCurrentUser();
  const [now] = useState(() => new Date());

  const hasVehicle = (user.vehicle?.consumptionLPer100 ?? 0) > 0;
  const inbox = useConversations();
  const unread = inbox.unread;
  const firstUnread = unread > 0 ? (inbox.items.find((c) => isUnread(c, user.id)) ?? null) : null;

  const next = useAsyncData(async () => {
    const [asPassenger, asDriver] = await Promise.all([
      bookingService.listMyBookings({ upcoming: true }),
      rideService.listMyRidesAsDriver({ upcoming: true }),
    ]);
    return { trip: pickNextTrip(asPassenger, asDriver.items), drivesUpcoming: asDriver.items.length > 0 };
  }, [user.id]);

  // Point(s) de RDV convenu(s) du prochain trajet : moi (passager) ou passagers confirmés (conducteur).
  const trip = next.data?.trip ?? null;
  const driverRideId = trip?.role === 'driver' ? trip.ride.id : null;
  const driverBookings = useAsyncData(
    async () => (driverRideId ? bookingService.listBookingsForRide(driverRideId) : []),
    [driverRideId],
  );
  const meetingIds = meetingPassengerIds(trip, user.id, driverBookings.data);
  const meetings = useAgreedMeetingPoints(trip?.ride.id ?? null, meetingIds);
  const meetingText = nextTripMeetingSummary(meetingIds.map((id) => meetings.points.get(id)));

  // Trajets déjà publiés (passés) : seulement utile si aucun véhicule n'est renseigné.
  const pastDriven = useAsyncData(
    async () => (hasVehicle ? true : (await rideService.listMyRidesAsDriver({ upcoming: false })).items.length > 0),
    [user.id, hasVehicle],
  );

  const pending = useAsyncData(() => bookingService.countPendingRequestsForMe(), [user.id]);
  const due = useAsyncData(() => paymentService.totalsAsPassenger(), [user.id]);

  const nearby = useAsyncData(async () => {
    const from = new Date();
    const results = await rideService.searchRides({
      fromDate: from,
      toDate: endOfParisDay(addDaysToDayKey(toDayKey(from), NEARBY_DAYS - 1)),
    });
    return { top: pickNearbyRides(results, 3), total: results.length };
  }, [user.id]);

  const pendingCount = pending.data ?? 0;
  const dueCents = due.data?.pendingCents ?? 0;
  const driverKnown = hasVehicle || (next.data !== undefined && pastDriven.data !== undefined) || pendingCount > 0;
  const isDriver = isDriverUser({
    consumptionLPer100: user.vehicle?.consumptionLPer100,
    hasPublishedRides: Boolean(next.data?.drivesUpcoming || pastDriven.data),
    pendingRequests: pendingCount,
  });
  // Tant que le profil conducteur n'est pas déterminé (chargement / erreur), on n'affiche pas la carte d'incitation.
  const showPendingCard = isDriver;
  const showBecomeDriver = driverKnown && !isDriver;

  return (
    <>
      <PageHeader
        eyebrow={formatDate(now, { long: true })}
        title={greeting(user.firstName, now)}
        subtitle="Votre covoiturage MJS en un coup d’œil."
        actions={
          <>
            <ButtonLink to="/rides" leftIcon="search">
              Trouver un trajet
            </ButtonLink>
            <ButtonLink to="/offer" variant="secondary" leftIcon="plus">
              Proposer un trajet
            </ButtonLink>
          </>
        }
      />

      <OfflineNotice />

      <div className="flex flex-col gap-8">
        {unread > 0 && (
          <Link
            to={unread === 1 && firstUnread ? `/messages/${encodeURIComponent(firstUnread.id)}` : '/messages'}
            className={cn(cardClasses({ padding: 'sm', interactive: true }), 'flex items-center gap-3')}
          >
            <span className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-brand-soft text-brand-ink">
              <Icon name="mail" size={20} />
              <span className="absolute -right-1 -top-1 size-3 rounded-full bg-brand ring-2 ring-surface" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-ink">
                {unread} {plural(unread, 'nouveau message', 'nouveaux messages')}
              </span>
              <span className="block truncate text-sm text-muted">
                {firstUnread
                  ? `De ${interlocutorOf(firstUnread, user.id).name} · ${firstUnread.rideLabel}${unread > 1 ? ` et ${unread - 1} ${plural(unread - 1, 'autre conversation', 'autres conversations')}` : ''}`
                  : 'Ouvrez la messagerie pour les lire.'}
              </span>
            </span>
            <Icon name="chevron-right" size={18} className="text-muted" />
          </Link>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Prochain trajet */}
          <section className="lg:col-span-2" aria-labelledby="next-trip-title">
            <h2 id="next-trip-title" className="mb-3 font-display text-base font-semibold tracking-tight text-ink sm:text-lg">
              Votre prochain trajet
            </h2>
            {next.loading ? (
              <SkeletonCard />
            ) : next.error && next.data === undefined ? (
              <LoadErrorState error={next.error} onRetry={next.reload} />
            ) : next.data?.trip ? (
              <NextTripBlock trip={next.data.trip} meeting={meetingText} />
            ) : (
              <EmptyState
                icon="calendar"
                title="Aucun trajet prévu"
                description="Rejoignez un collègue qui passe près de chez vous, ou proposez vos places libres."
                action={
                  <ButtonLink to="/rides" variant="dark" leftIcon="search" size="sm">
                    Voir les trajets disponibles
                  </ButtonLink>
                }
              />
            )}
          </section>

          {/* Chiffres clés */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-1 lg:content-start lg:pt-10">
            {showPendingCard && (
              <StatCard
                label="Demandes à traiter"
                icon="users"
                tone={pendingCount > 0 ? 'warning' : 'default'}
                loading={pending.loading}
                value={pending.error && pending.data === undefined ? '—' : String(pendingCount)}
                hint={
                  pending.error && pending.data === undefined
                    ? 'Indisponible pour le moment'
                    : pendingCount > 0
                      ? `${plural(pendingCount, 'Passager', 'Passagers')} en attente sur vos trajets`
                      : 'Aucune demande en attente'
                }
                to="/my-rides"
              />
            )}
            {showBecomeDriver && (
              <Link
                to="/offer"
                className={cn(cardClasses({ padding: 'sm', interactive: true, tone: 'sunken' }), 'flex flex-col gap-1.5')}
              >
                <span className="flex items-center gap-2 text-sm font-medium text-ink">
                  <Icon name="car" size={17} className="text-muted" />
                  Devenir conducteur
                </span>
                <span className="text-xs text-muted">Vous avez une voiture ? Proposez vos places libres et partagez les frais.</span>
              </Link>
            )}
            <StatCard
              className={!showPendingCard && !showBecomeDriver ? 'col-span-2 lg:col-span-1' : undefined}
              label="À régler"
              icon="wallet"
              tone={dueCents > 0 ? 'gold' : 'default'}
              loading={due.loading}
              value={due.error && due.data === undefined ? '—' : formatMoney(dueCents)}
              hint={
                due.error && due.data === undefined
                  ? 'Indisponible pour le moment'
                  : dueCents > 0
                    ? 'Participations à verser à vos conducteurs'
                    : 'Vous êtes à jour'
              }
              to="/payments"
            />
          </div>
        </div>

        {/* Trajets disponibles proches */}
        <Section
          title="Trajets disponibles près de chez vous"
          description={`Les ${NEARBY_DAYS} prochains jours, du plus proche au plus éloigné de votre domicile${user.homeAddress?.city ? ` (${user.homeAddress.city})` : ''}.`}
          action={
            <ButtonLink to="/rides" variant="ghost" size="sm" rightIcon="arrow-right">
              Tout voir{nearby.data && nearby.data.total > 0 ? ` (${nearby.data.total})` : ''}
            </ButtonLink>
          }
        >
          {nearby.loading ? (
            <SkeletonList count={3} />
          ) : nearby.error && nearby.data === undefined ? (
            <LoadErrorState error={nearby.error} onRetry={nearby.reload} />
          ) : !nearby.data || nearby.data.top.length === 0 ? (
            <EmptyState
              icon="car"
              title="Aucun trajet disponible cette semaine"
              description="Personne ne propose encore de trajet avec des places libres. Proposez le vôtre : vos collègues le verront ici."
              action={
                <ButtonLink to="/offer" variant="dark" leftIcon="plus" size="sm">
                  Proposer un trajet
                </ButtonLink>
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {nearby.data.top.map((r) => (
                <li key={r.ride.id}>
                  <RideCard
                    ride={r.ride}
                    distanceKm={r.distanceKm}
                    estimatedShareCents={listedShareCents(r)}
                    bookingStatus={r.myBooking?.status}
                    to={`/rides/${r.ride.id}`}
                  />
                </li>
              ))}
            </ul>
          )}
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Icon name="info" size={14} />
            Distance à vol d’oiseau entre votre domicile et le point de départ du conducteur.
          </p>
        </Section>
      </div>
    </>
  );
}

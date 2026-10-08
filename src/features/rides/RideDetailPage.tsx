/**
 * Détail d'un trajet côté passager (§37) : conducteur, véhicule, itinéraire, date/heure, distances,
 * places, participation estimée + explication, et demande de place (§11).
 * Si l'utilisateur est le conducteur du trajet → redirection vers /my-rides/:rideId.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { formatDate, formatMoney, formatTime, plural } from '@/domain/format';
import { formatDistance } from '@/domain/geo';
import type { Booking, Ride } from '@/domain/types';
import { bookingService, rideService } from '@/services';
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  PageHeader,
  PriceSummary,
  Skeleton,
  SkeletonCard,
  StatusBadge,
  UserAvatar,
  useToast,
  type IconName,
} from '@/ui';
import { useOpenConversation } from '@/features/messages/useOpenConversation';
import { RideMeetingPointCard } from '@/features/messages/RideMeetingPointCard';
import { useAgreedMeetingPoints } from '@/features/messages/useAgreedMeetingPoints';
import { InlineAlert, LoadErrorState, OfflineNotice } from './feedback';
import {
  bookingErrorMessage,
  canCancelBooking,
  coefficientBasisText,
  formatCoefficientPercent,
  isStaleBookingError,
  passengerPricing,
  passengerRideState,
  seatsLeft,
  type PassengerRideState,
} from './rideDetailModel';
import { useAsyncData, useOnlineStatus } from './useAsyncData';

const coefFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

interface DetailData {
  ride: Ride | null;
  booking: Booking | null;
}

function Fact({ icon, label, value, hint }: { icon: IconName; label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sunken text-ink-soft">
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-muted">{label}</dt>
        <dd className="text-[0.9375rem] font-medium text-ink tabular">{value}</dd>
        {hint && <dd className="text-xs text-muted">{hint}</dd>}
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start" aria-busy="true">
      <div className="flex flex-col gap-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-56 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
      </div>
    </div>
  );
}

export default function RideDetailPage() {
  const { rideId = '' } = useParams();
  const user = useCurrentUser();
  const toast = useToast();
  const online = useOnlineStatus();
  const [requesting, setRequesting] = useState(false);
  const [justRequested, setJustRequested] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const chat = useOpenConversation();

  const detail = useAsyncData<DetailData>(async () => {
    const ride = await rideService.getRide(rideId);
    if (!ride || ride.driverId === user.id) return { ride, booking: null };
    const mine = await bookingService.listMyBookings({ upcoming: ride.departureAt.getTime() >= Date.now() });
    return { ride, booking: mine.find((b) => b.booking.rideId === ride.id)?.booking ?? null };
  }, [rideId, user.id]);
  // Point de RDV convenu : chargé en parallèle du trajet (null toléré), mis à jour en direct via la boîte de réception.
  const meeting = useAgreedMeetingPoints(rideId || null, [user.id]);
  // Point accepté en direct alors que j'ai une demande active : le coefficient est recalculé côté serveur → recharger.
  const myAgreedId = meeting.points.has(user.id) ? (meeting.points.get(user.id)?.messageId ?? null) : undefined;
  const loadedBooking = detail.data?.booking ?? null;
  const activeBooking =
    detail.data?.ride?.status === 'OPEN' && (loadedBooking?.status === 'PENDING' || loadedBooking?.status === 'CONFIRMED');
  const prevAgreedId = useRef<string | null | undefined>(undefined);
  const { reload } = detail;
  useEffect(() => {
    const prev = prevAgreedId.current;
    prevAgreedId.current = myAgreedId;
    if (activeBooking && prev !== undefined && myAgreedId !== undefined && prev !== myAgreedId) reload();
  }, [myAgreedId, activeBooking, reload]);

  const header = <PageHeader back="/rides" backLabel="Trajets" title="Détail du trajet" />;

  if (detail.loading) {
    return (
      <>
        {header}
        <DetailSkeleton />
      </>
    );
  }
  if (detail.error && !detail.data) {
    return (
      <>
        {header}
        <OfflineNotice />
        <LoadErrorState error={detail.error} onRetry={detail.reload} title="Impossible de charger ce trajet" />
      </>
    );
  }
  const ride = detail.data?.ride ?? null;
  const booking = detail.data?.booking ?? null;
  if (!ride) {
    return (
      <>
        {header}
        <EmptyState
          icon="route"
          title="Trajet introuvable"
          description="Ce trajet n’existe pas ou a été supprimé."
          action={
            <ButtonLink to="/rides" variant="dark" leftIcon="search">
              Rechercher un trajet
            </ButtonLink>
          }
        />
      </>
    );
  }
  if (ride.driverId === user.id) return <Navigate to={`/my-rides/${ride.id}`} replace />;

  const state = passengerRideState(ride, booking);
  const agreed = meeting.points.get(user.id) ?? null;
  const pricing = passengerPricing(ride, booking, user.homeAddress?.location ?? null, agreed);
  const left = seatsLeft(ride);
  const destName = ride.destination.isMjs ? 'MJS' : ride.destination.city || ride.destination.label;
  const showMeeting = ride.status === 'OPEN' && (booking?.status === 'CONFIRMED' || booking?.status === 'PENDING');

  const request = async () => {
    setActionError(null);
    setRequesting(true);
    try {
      await bookingService.requestSeat(ride.id);
      setJustRequested(true);
      toast.success('Demande envoyée', `${ride.driverName} doit maintenant valider votre demande.`);
      detail.reload();
    } catch (e) {
      const known = bookingErrorMessage(e);
      if (known) setActionError(known);
      else toast.error(e);
      if (isStaleBookingError(e)) detail.reload();
    } finally {
      setRequesting(false);
    }
  };

  const cancel = async () => {
    try {
      await bookingService.cancelMyBooking(ride.id);
      setAskCancel(false);
      setJustRequested(false);
      setActionError(null);
      toast.success(booking?.status === 'CONFIRMED' ? 'Place annulée' : 'Demande annulée');
      detail.reload();
    } catch (e) {
      setAskCancel(false);
      const known = bookingErrorMessage(e);
      if (known) setActionError(known);
      else toast.error(e);
      if (isStaleBookingError(e)) detail.reload();
    }
  };

  return (
    <>
      <PageHeader
        back="/rides"
        backLabel="Trajets"
        eyebrow={formatDate(ride.departureAt, { long: true })}
        title={`${ride.departure.city || ride.departure.label} → ${destName}`}
        subtitle={`Départ à ${formatTime(ride.departureAt)} avec ${ride.driverName}`}
      />
      <OfflineNotice />

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        {/* Colonne principale */}
        <div className="flex flex-col gap-4">
          <Card>
            {/* Conducteur */}
            <div className="flex items-center gap-3">
              <UserAvatar initials={ride.driverInitials} name={ride.driverName} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">Conducteur</p>
                <p className="truncate font-display text-lg font-semibold text-ink">{ride.driverName}</p>
                <p className="flex items-center gap-1.5 truncate text-sm text-muted">
                  <Icon name="car" size={15} />
                  {ride.vehicleLabel ?? 'Véhicule non précisé'}
                </p>
              </div>
              {booking ? <StatusBadge kind="booking" status={booking.status} size="md" /> : <StatusBadge kind="ride" status={ride.status} size="md" />}
            </div>

            {/* Itinéraire */}
            <ol className="mt-5 flex flex-col gap-0 border-t border-line pt-5" aria-label="Itinéraire">
              <li className="flex gap-3">
                <div className="flex w-14 shrink-0 flex-col items-start">
                  <span className="font-display text-xl font-semibold leading-none text-ink tabular">{formatTime(ride.departureAt)}</span>
                </div>
                <div className="flex flex-col items-center pt-1" aria-hidden>
                  <span className="size-2.5 rounded-full border-2 border-ink" />
                  <span className="my-1 w-px flex-1 bg-line-strong" />
                </div>
                <div className="min-w-0 flex-1 pb-5">
                  <p className="text-xs text-muted">Départ (zone)</p>
                  <p className="font-medium text-ink">{ride.departure.city || ride.departure.label}</p>
                  {ride.departure.label && ride.departure.label !== ride.departure.city && (
                    <p className="text-sm text-muted">{ride.departure.label}</p>
                  )}
                </div>
              </li>
              <li className="flex gap-3">
                <div className="w-14 shrink-0" />
                <div className="flex flex-col items-center pt-1" aria-hidden>
                  <span className={ride.destination.isMjs ? 'size-2.5 rounded-[2px] bg-brand' : 'size-2.5 rounded-[2px] bg-ink'} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted">Destination</p>
                  <p className="font-medium text-ink">{ride.destination.isMjs ? 'Manufacture Joaillière Suisse (MJS)' : ride.destination.city}</p>
                  <p className="text-sm text-muted">{ride.destination.label}</p>
                </div>
              </li>
            </ol>
          </Card>

          <Card>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact icon="calendar" label="Date" value={formatDate(ride.departureAt, { long: true })} />
              <Fact icon="clock" label="Heure de départ" value={formatTime(ride.departureAt)} />
              <Fact
                icon="map-pin"
                label="Distance depuis votre domicile"
                value={pricing.distanceToDepartureKm === null ? '—' : formatDistance(pricing.distanceToDepartureKm)}
                hint="À vol d’oiseau, jusqu’au point de départ"
              />
              <Fact
                icon="route"
                label="Distance routière du trajet"
                value={formatDistance(ride.snapshot.roadDistanceKm)}
                hint={ride.snapshot.distanceSource === 'ESTIMATED' ? 'Estimée (itinéraire indisponible)' : undefined}
              />
              <Fact
                icon="seat"
                label="Places restantes"
                value={left === 0 ? 'Complet' : `${left} sur ${ride.seatsTotal}`}
                hint={`${ride.seatsTaken} ${plural(ride.seatsTaken, 'passager confirmé', 'passagers confirmés')}`}
              />
              <Fact
                icon="leaf"
                label="Coefficient de distance"
                value={`${formatCoefficientPercent(pricing.coefficient)} (${coefFormat.format(pricing.coefficient)})`}
                hint={
                  <>
                    {coefficientBasisText(pricing.basis, pricing.pickupLabel)}
                    {pricing.pickupToDestinationKm !== null && (
                      <> · {formatDistance(pricing.pickupToDestinationKm)} restants jusqu’à {destName}</>
                    )}
                    . {pricing.coefficient < 1 ? 'Pris en route : vous payez moins.' : 'Trajet complet jusqu’à destination.'}
                  </>
                }
              />
            </dl>
          </Card>
        </div>

        {/* Colonne latérale : prix + action */}
        <div className="flex flex-col gap-4 lg:sticky lg:top-10">
          <BookingPanel
            ride={ride}
            booking={booking}
            state={state}
            justRequested={justRequested}
            requesting={requesting}
            online={online}
            error={actionError}
            onRequest={request}
            onAskCancel={() => setAskCancel(true)}
            shareCents={pricing.shareCents}
            shareKind={pricing.kind}
          />
          {showMeeting ? (
            <RideMeetingPointCard
              point={meeting.points.get(user.id)}
              withName={ride.driverName}
              onDiscuss={() => void chat.open(ride.id)}
              discussBusy={chat.busyKey === ride.id}
              disabled={!online}
            />
          ) : ride.status === 'OPEN' && (
            <Button
              variant="secondary"
              fullWidth
              leftIcon={booking?.status === 'CONFIRMED' ? 'map-pin' : 'mail'}
              loading={chat.busyKey === ride.id}
              disabled={!online}
              onClick={() => void chat.open(ride.id)}
            >
              {booking?.status === 'CONFIRMED' ? 'Discuter du point de rendez-vous' : 'Contacter le conducteur'}
            </Button>
          )}
          <PriceSummary
            snapshot={ride.snapshot}
            passengers={pricing.passengers}
            coefficient={pricing.coefficient}
            coefficientBasis={pricing.basis}
            coefficientBasisLabel={coefficientBasisText(pricing.basis, pricing.pickupLabel)}
            pickupToDestinationKm={pricing.pickupToDestinationKm ?? undefined}
            shareCents={pricing.shareCents}
            shareKind={pricing.kind}
            showExplanation
          />
          <p className="px-1 text-xs leading-relaxed text-muted">
            Participation = coût total du trajet ÷ nombre de passagers confirmés × coefficient de distance. Le conducteur n’est pas
            compté. Montant {pricing.kind === 'final' ? 'figé à la clôture du trajet' : 'indicatif tant que le trajet n’est pas clôturé'}.
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={askCancel}
        tone="danger"
        title={booking?.status === 'CONFIRMED' ? 'Annuler votre place ?' : 'Annuler votre demande ?'}
        message={
          booking?.status === 'CONFIRMED'
            ? `Votre place sera libérée et ${ride.driverName} ne vous comptera plus parmi les passagers.`
            : `Votre demande auprès de ${ride.driverName} sera retirée.`
        }
        confirmLabel={booking?.status === 'CONFIRMED' ? 'Annuler ma place' : 'Annuler ma demande'}
        cancelLabel="Garder"
        onConfirm={cancel}
        onCancel={() => setAskCancel(false)}
      />
    </>
  );
}

interface BookingPanelProps {
  ride: Ride;
  booking: Booking | null;
  state: PassengerRideState;
  justRequested: boolean;
  requesting: boolean;
  online: boolean;
  error: string | null;
  onRequest: () => void;
  onAskCancel: () => void;
  shareCents: number;
  shareKind: 'estimated' | 'final';
}

/** Bloc d'action : demander une place / suivi de la demande (§37 : envoyée, en attente, confirmé, refusé). */
function BookingPanel({ ride, booking, state, justRequested, requesting, online, error, onRequest, onAskCancel, shareCents, shareKind }: BookingPanelProps) {
  const cancellable = canCancelBooking(ride, booking);
  let body: ReactNode;
  switch (state) {
    case 'CAN_REQUEST':
      body = (
        <>
          <p className="text-sm text-ink-soft">
            Participation estimée <strong className="font-semibold text-ink tabular">{formatMoney(shareCents)}</strong>. {ride.driverName} valide
            chaque demande ; vous n’êtes compté dans le calcul qu’une fois confirmé.
          </p>
          <Button fullWidth size="lg" leftIcon="seat" loading={requesting} disabled={!online} onClick={onRequest}>
            Demander une place
          </Button>
          {!online && <p className="text-xs text-muted">Connexion requise pour envoyer une demande.</p>}
        </>
      );
      break;
    case 'PENDING':
      body = (
        <InlineAlert tone="warning">
          <p className="font-semibold">{justRequested ? 'Demande envoyée' : 'Demande en attente'}</p>
          <p>
            En attente de validation par {ride.driverName}
            {booking ? `, envoyée le ${formatDate(booking.createdAt)} à ${formatTime(booking.createdAt)}` : ''}.
          </p>
        </InlineAlert>
      );
      break;
    case 'CONFIRMED':
      body = (
        <div role="status" className="flex items-start gap-2.5 rounded-[12px] border border-success/25 bg-success-soft px-3.5 py-3 text-sm text-success-ink">
          <Icon name="check" size={17} className="mt-px shrink-0" />
          <div>
            <p className="font-semibold">Place confirmée</p>
            <p>
              Rendez-vous à {formatTime(ride.departureAt)} à {ride.departure.city || ride.departure.label}. Participation estimée{' '}
              {formatMoney(shareCents)}, ajustée si d’autres passagers sont confirmés.
            </p>
          </div>
        </div>
      );
      break;
    case 'REJECTED':
      body = (
        <>
          <InlineAlert tone="danger">
            <p className="font-semibold">Demande refusée</p>
            <p>{ride.driverName} n’a pas pu vous prendre sur ce trajet.</p>
          </InlineAlert>
          <ButtonLink to="/rides" variant="dark" fullWidth leftIcon="search">
            Voir d’autres trajets
          </ButtonLink>
        </>
      );
      break;
    case 'FULL':
      body = (
        <>
          <InlineAlert tone="info">
            <p className="font-semibold">Trajet complet</p>
            <p>Toutes les places sont déjà confirmées.</p>
          </InlineAlert>
          <ButtonLink to="/rides" variant="dark" fullWidth leftIcon="search">
            Voir d’autres trajets
          </ButtonLink>
        </>
      );
      break;
    case 'DEPARTED':
      body = (
        <InlineAlert tone="info">
          <p>Ce trajet est déjà parti : il n’accepte plus de demande.</p>
        </InlineAlert>
      );
      break;
    case 'COMPLETED':
      body =
        booking?.status === 'CONFIRMED' ? (
          <>
            <InlineAlert tone="info">
              <p className="font-semibold">Trajet terminé</p>
              <p>
                Participation {shareKind === 'final' ? 'finale' : 'estimée'} : <strong className="tabular">{formatMoney(shareCents)}</strong>, à
                régler directement à {ride.driverName}.
              </p>
            </InlineAlert>
            <ButtonLink to="/payments" variant="dark" fullWidth leftIcon="wallet">
              Voir mes paiements
            </ButtonLink>
          </>
        ) : (
          <InlineAlert tone="info">
            <p>Ce trajet est terminé.</p>
          </InlineAlert>
        );
      break;
    case 'CANCELLED':
      body = (
        <>
          <InlineAlert tone="danger">
            <p className="font-semibold">Trajet annulé</p>
            <p>{ride.driverName} a annulé ce trajet.</p>
          </InlineAlert>
          <ButtonLink to="/rides" variant="dark" fullWidth leftIcon="search">
            Trouver un autre trajet
          </ButtonLink>
        </>
      );
      break;
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-display text-base font-semibold text-ink">Votre place</h2>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {body}
      {cancellable && (
        <Button variant="ghost" size="sm" leftIcon="x" onClick={onAskCancel} disabled={!online} className="self-start">
          {booking?.status === 'CONFIRMED' ? 'Annuler ma place' : 'Annuler ma demande'}
        </Button>
      )}
    </Card>
  );
}

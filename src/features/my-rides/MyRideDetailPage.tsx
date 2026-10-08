/**
 * Détail d'un trajet côté conducteur (/my-rides/:rideId) :
 * demandes (accepter / refuser), péage, annulation, clôture (§11, §16, §22, §23).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import type { Booking, Ride } from '@/domain/types';
import { formatDate, formatDateTime, formatMoney, formatTime, plural } from '@/domain/format';
import { formatDistance } from '@/domain/geo';
import { useCurrentUser } from '@/app/session';
import { notifyCountsChanged } from '@/layout/usePendingRequests';
import { AppError, bookingService, rideLabel, rideService } from '@/services';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  MoneyField,
  PageHeader,
  PriceSummary,
  Section,
  SkeletonCard,
  SkeletonList,
  StatusBadge,
  UserAvatar,
  useToast,
  type IconName,
} from '@/ui';
import { useOpenConversation } from '@/features/messages/useOpenConversation';
import { useAgreedMeetingPoints } from '@/features/messages/useAgreedMeetingPoints';
import { BookingRow } from './BookingRow';
import { agreedPointChanged, bookingShare, finalShareLines, groupBookings, isDepartureInFuture, isFull, rideActions } from './myRidesModel';

type Busy = { bookingId: string; action: 'accept' | 'reject' } | null;

function InfoRow({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Icon name={icon} size={18} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        <div className="text-sm font-medium text-ink">{children}</div>
      </div>
    </div>
  );
}

export default function MyRideDetailPage() {
  const { rideId = '' } = useParams();
  const user = useCurrentUser();
  const toast = useToast();

  // Données chargées pour `loaded.rideId` ; tant que ce n'est pas l'id courant → chargement.
  const [loaded, setLoaded] = useState<{ rideId: string; ride: Ride | null; bookings: Booking[] } | null>(null);
  const ride: Ride | null | undefined = loaded?.rideId === rideId ? loaded.ride : undefined;
  const bookings = useMemo(() => (loaded?.rideId === rideId ? loaded.bookings : []), [loaded, rideId]);
  const [errorFor, setErrorFor] = useState<string | null>(null);
  const loadError = errorFor === rideId;
  const [busy, setBusy] = useState<Busy>(null);
  const [toll, setToll] = useState<number | null>(null);
  const [savingToll, setSavingToll] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [askComplete, setAskComplete] = useState(false);
  const chat = useOpenConversation();

  const fetchAll = useCallback(
    () => Promise.all([rideService.getRide(rideId), bookingService.listBookingsForRide(rideId)]),
    [rideId],
  );
  const apply = useCallback(
    ([r, b]: [Ride | null, Booking[]]) => {
      setLoaded({ rideId, ride: r, bookings: b });
      setToll(r ? r.snapshot.tollUsedCents : null);
      setErrorFor(null);
    },
    [rideId],
  );
  const fail = useCallback(
    (e: unknown) => {
      setErrorFor(rideId);
      toast.error(e);
    },
    [rideId, toast],
  );

  /** Rechargement après une action. */
  const load = useCallback(() => fetchAll().then(apply, fail), [fetchAll, apply, fail]);

  useEffect(() => {
    let alive = true;
    fetchAll().then(
      (res) => {
        if (alive) apply(res);
      },
      (e: unknown) => {
        if (alive) fail(e);
      },
    );
    return () => {
      alive = false;
    };
  }, [fetchAll, apply, fail]);

  const groups = useMemo(() => groupBookings(bookings), [bookings]);
  // Points de RDV convenus des passagers confirmés : lus en parallèle (null toléré), en direct via la boîte de réception.
  const confirmedIds = useMemo(() => groups.confirmed.map((b) => b.passengerId), [groups]);
  const meetings = useAgreedMeetingPoints(ride && ride.status !== 'COMPLETED' && ride.status !== 'CANCELLED' ? rideId : null, confirmedIds);
  // Un point de RDV accepté en direct recalcule le coefficient du passager côté serveur → recharger les réservations.
  const agreedIds = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const [pid, p] of meetings.points) m.set(pid, p?.messageId ?? null);
    return m;
  }, [meetings.points]);
  const prevAgreed = useRef<ReadonlyMap<string, string | null>>(new Map());
  const rideOpen = ride?.status === 'OPEN';
  useEffect(() => {
    const prev = prevAgreed.current;
    prevAgreed.current = agreedIds;
    if (rideOpen && agreedPointChanged(prev, agreedIds)) void load();
  }, [agreedIds, rideOpen, load]);

  if (ride === undefined) {
    if (loadError) {
      return (
        <>
          <PageHeader title="Mon trajet" back="/my-rides" />
          <EmptyState
            icon="alert"
            title="Impossible de charger ce trajet"
            description="Vérifiez votre connexion puis réessayez."
            action={
              <Button variant="secondary" leftIcon="repeat" onClick={() => void load()}>
                Réessayer
              </Button>
            }
          />
        </>
      );
    }
    return (
      <>
        <PageHeader title="Mon trajet" back="/my-rides" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <SkeletonList count={2} />
          <SkeletonCard />
        </div>
      </>
    );
  }

  if (ride === null || ride.driverId !== user.id) {
    return (
      <>
        <PageHeader title="Mon trajet" back="/my-rides" />
        <EmptyState
          icon="car"
          title={ride === null ? 'Trajet introuvable' : 'Ce trajet ne vous appartient pas'}
          description={ride === null ? 'Il a peut-être été supprimé.' : 'Seul le conducteur peut gérer ce trajet.'}
          action={
            ride ? (
              <ButtonLink to={`/rides/${ride.id}`} variant="secondary">
                Voir le trajet
              </ButtonLink>
            ) : (
              <ButtonLink to="/my-rides" variant="secondary">
                Mes trajets
              </ButtonLink>
            )
          }
        />
      </>
    );
  }

  const actions = rideActions(ride);
  const full = isFull(ride);
  const future = isDepartureInFuture(ride);
  const anyBusy = busy !== null;

  const decide = async (b: Booking, action: 'accept' | 'reject') => {
    setBusy({ bookingId: b.id, action });
    try {
      if (action === 'accept') {
        await bookingService.acceptBooking(b.id);
        toast.success(`${b.passengerName} est confirmé·e`, 'Sa participation est désormais prise en compte.');
      } else {
        await bookingService.rejectBooking(b.id);
        toast.info('Demande refusée', `${b.passengerName} sera informé·e.`);
      }
    } catch (e) {
      if (e instanceof AppError && e.code === 'RIDE_FULL') {
        toast.error('Trajet complet', 'Plus aucune place disponible : refusez la demande ou augmentez les places lors d’un prochain trajet.');
      } else {
        toast.error(e);
      }
    } finally {
      setBusy(null);
      notifyCountsChanged();
      await load();
    }
  };

  const saveToll = async () => {
    if (toll === null || toll < 0) return;
    setSavingToll(true);
    try {
      await rideService.updateRideToll(ride.id, toll);
      toast.success('Péage mis à jour', 'Le coût du trajet a été recalculé.');
      await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setSavingToll(false);
    }
  };

  const cancelRide = async () => {
    try {
      await rideService.cancelRide(ride.id);
      setAskCancel(false);
      toast.success('Trajet annulé', 'Les demandes et réservations ont été annulées.');
      notifyCountsChanged();
      await load();
    } catch (e) {
      toast.error(e);
      throw e;
    }
  };

  const completeRide = async () => {
    try {
      await rideService.completeRide(ride.id);
      setAskComplete(false);
      toast.success('Trajet clôturé', ride.seatsTaken > 0 ? 'Les participations sont figées et les paiements créés.' : undefined);
      notifyCountsChanged();
      await load();
    } catch (e) {
      toast.error(e);
      if (e instanceof AppError && e.code === 'UNKNOWN') await load();
      throw e;
    }
  };

  const tollChanged = toll !== null && toll !== ride.snapshot.tollUsedCents;
  const finals = ride.status === 'COMPLETED' ? finalShareLines(ride, bookings) : null;
  const activeBookings = groups.pending.length + groups.confirmed.length;

  return (
    <>
      <PageHeader
        back="/my-rides"
        backLabel="Mes trajets"
        eyebrow={ride.recurrenceGroupId ? 'Trajet récurrent' : 'Mon trajet'}
        title={rideLabel(ride)}
        subtitle={`${formatDate(ride.departureAt, { long: true })} à ${formatTime(ride.departureAt)}`}
        actions={<StatusBadge kind="ride" status={ride.status} />}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
        <div className="min-w-0 space-y-8">
          {ride.status === 'CANCELLED' && (
            <div className="flex items-start gap-2.5 rounded-[12px] bg-danger-soft px-4 py-3 text-sm text-danger-ink">
              <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
              <p>Ce trajet a été annulé{ride.cancelledAt ? ` le ${formatDateTime(ride.cancelledAt)}` : ''}.</p>
            </div>
          )}

          {finals && (
            <Section
              title="Participations finales"
              description="Montants figés à la clôture. Le règlement se fait directement entre collègues."
              action={
                <ButtonLink to="/payments" variant="secondary" size="sm" rightIcon="arrow-right">
                  Paiements
                </ButtonLink>
              }
            >
              {finals.lines.length === 0 ? (
                <Card tone="sunken">
                  <p className="text-sm text-muted">Aucun passager confirmé : aucun paiement n’a été créé.</p>
                </Card>
              ) : (
                <Card>
                  <ul className="divide-y divide-line">
                    {finals.lines.map((l) => (
                      <li key={l.bookingId} className="flex items-center gap-3 py-2.5 first:pt-0">
                        <UserAvatar initials={l.passengerInitials} name={l.passengerName} size="sm" />
                        <span className="min-w-0 flex-1 truncate text-sm text-ink">{l.passengerName}</span>
                        <span className="font-medium text-ink tabular">{formatMoney(l.cents)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                    <span className="text-sm font-semibold text-ink">Total à recevoir</span>
                    <span className="font-display text-lg font-semibold text-ink tabular">{formatMoney(finals.totalCents)}</span>
                  </div>
                </Card>
              )}
            </Section>
          )}

          {actions.canDecide && (
            <Section
              title={
                <span className="inline-flex items-center gap-2">
                  Demandes en attente
                  {groups.pending.length > 0 && (
                    <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white tabular">{groups.pending.length}</span>
                  )}
                </span>
              }
              description={
                full
                  ? 'Votre trajet est complet : vous ne pouvez plus accepter de demande.'
                  : `${ride.seatsTotal - ride.seatsTaken} ${plural(ride.seatsTotal - ride.seatsTaken, 'place encore disponible', 'places encore disponibles')}.`
              }
            >
              {groups.pending.length === 0 ? (
                <Card tone="sunken">
                  <p className="text-sm text-muted">Aucune demande en attente pour le moment.</p>
                </Card>
              ) : (
                <Card>
                  <ul className="divide-y divide-line">
                    {groups.pending.map((b) => (
                      <BookingRow
                        key={b.id}
                        booking={b}
                        share={bookingShare(ride, b)}
                        decidable
                        full={full}
                        disabled={anyBusy && busy?.bookingId !== b.id}
                        busy={busy?.bookingId === b.id ? busy.action : null}
                        onAccept={() => void decide(b, 'accept')}
                        onReject={() => void decide(b, 'reject')}
                        onMessage={() => void chat.open(ride.id, b.passengerId)}
                        messageBusy={chat.busyKey === b.passengerId}
                      />
                    ))}
                  </ul>
                </Card>
              )}
            </Section>
          )}

          {ride.status !== 'COMPLETED' && (
            <Section title={`Passagers confirmés (${ride.seatsTaken}/${ride.seatsTotal})`}>
              {groups.confirmed.length === 0 ? (
                <Card tone="sunken">
                  <p className="text-sm text-muted">Aucun passager confirmé.</p>
                </Card>
              ) : (
                <Card>
                  <ul className="divide-y divide-line">
                    {groups.confirmed.map((b) => (
                      <BookingRow
                        key={b.id}
                        booking={b}
                        share={bookingShare(ride, b)}
                        onMessage={() => void chat.open(ride.id, b.passengerId)}
                        messageBusy={chat.busyKey === b.passengerId}
                        showMeetingPoint={ride.status !== 'CANCELLED'}
                        meetingPoint={meetings.points.get(b.passengerId)}
                      />
                    ))}
                  </ul>
                </Card>
              )}
            </Section>
          )}

          {groups.closed.length > 0 && (
            <Section title="Demandes refusées ou annulées">
              <Card>
                <ul className="divide-y divide-line">
                  {groups.closed.map((b) => (
                    <BookingRow key={b.id} booking={b} share={null} />
                  ))}
                </ul>
              </Card>
            </Section>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card padding="sm" className="divide-y divide-line px-4">
            <InfoRow icon="map-pin" label="Départ">
              {ride.departure.label}
            </InfoRow>
            <InfoRow icon="flag" label="Destination">
              {ride.destination.isMjs ? `MJS — ${ride.destination.label}` : ride.destination.label}
            </InfoRow>
            <InfoRow icon="clock" label="Départ prévu">
              {formatDateTime(ride.departureAt)}
            </InfoRow>
            <InfoRow icon="route" label="Distance routière">
              <span className="inline-flex items-center gap-2">
                {formatDistance(ride.snapshot.roadDistanceKm)}
                {ride.snapshot.distanceSource === 'ESTIMATED' && <Badge tone="warning">Estimée</Badge>}
              </span>
            </InfoRow>
            <InfoRow icon="seat" label="Places">
              <span className="tabular">
                {ride.seatsTaken} {plural(ride.seatsTaken, 'occupée', 'occupées')} sur {ride.seatsTotal}
              </span>
            </InfoRow>
            {ride.vehicleLabel && (
              <InfoRow icon="car" label="Véhicule">
                {ride.vehicleLabel}
              </InfoRow>
            )}
          </Card>

          <PriceSummary snapshot={ride.snapshot} passengers={ride.seatsTaken > 0 ? ride.seatsTaken : undefined} />

          {actions.canEditToll && (
            <Card>
              <MoneyField label="Péage" valueCents={toll} onChangeCents={setToll} minCents={0} hint="Modifiable tant que le trajet est ouvert." />
              {tollChanged && (
                <Button variant="dark" size="sm" className="mt-3" leftIcon="check" onClick={() => void saveToll()} loading={savingToll}>
                  Enregistrer le péage
                </Button>
              )}
            </Card>
          )}

          {(actions.canComplete || actions.canCancel) && (
            <div className="flex flex-col gap-2">
              {actions.canComplete && (
                <Button leftIcon="check" fullWidth onClick={() => setAskComplete(true)} disabled={anyBusy}>
                  Clôturer le trajet
                </Button>
              )}
              {actions.canCancel && (
                <Button variant="ghost" leftIcon="x" fullWidth onClick={() => setAskCancel(true)} disabled={anyBusy}>
                  Annuler le trajet
                </Button>
              )}
            </div>
          )}
          {ride.status === 'COMPLETED' && ride.completedAt && (
            <p className="text-center text-xs text-muted">Clôturé le {formatDateTime(ride.completedAt)}</p>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={askCancel}
        tone="danger"
        title="Annuler ce trajet ?"
        message={
          activeBookings > 0
            ? `${plural(activeBookings, 'La demande ou réservation en cours sera annulée', `Les ${activeBookings} demandes et réservations en cours seront annulées`)}. Cette action est définitive.`
            : 'Le trajet ne sera plus proposé à vos collègues. Cette action est définitive.'
        }
        confirmLabel="Annuler le trajet"
        cancelLabel="Conserver"
        onConfirm={cancelRide}
        onCancel={() => setAskCancel(false)}
      />

      <ConfirmDialog
        open={askComplete}
        tone="primary"
        title="Clôturer ce trajet ?"
        message={
          ride.seatsTaken > 0
            ? `${plural(ride.seatsTaken, 'La participation du passager confirmé sera calculée puis figée', `Les participations des ${ride.seatsTaken} passagers confirmés seront calculées puis figées`)}, et les paiements « en attente » seront créés. Les demandes encore en attente seront annulées. Cette action est définitive.`
            : 'Aucun passager confirmé : le trajet sera clôturé sans paiement. Les demandes en attente seront annulées.'
        }
        confirmLabel="Clôturer"
        onConfirm={completeRide}
        onCancel={() => setAskComplete(false)}
      >
        {future && (
          <div className="flex items-start gap-2.5 rounded-[12px] bg-warning-soft px-3.5 py-3 text-sm text-warning-ink">
            <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
            <p>
              Le départ est prévu le {formatDateTime(ride.departureAt)}. Clôturez de préférence une fois le trajet effectué : les passagers ne
              pourront plus changer.
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}

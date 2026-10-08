/** Administration — trajets (§31) : consultation filtrée par statut, modération (annulation d'un trajet ouvert). */
import { useCallback, useState } from 'react';
import { formatDateTime, formatMoney, plural } from '@/domain/format';
import { formatDistance } from '@/domain/geo';
import { adminService, rideService, type Ride, type RideStatus } from '@/services';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Modal,
  PageHeader,
  PriceSummary,
  RideCard,
  SegmentedControl,
  SkeletonList,
  StatusBadge,
  useToast,
} from '@/ui';
import { usePagedList } from '@/features/payments/usePagedList';

type StatusFilter = 'ALL' | RideStatus;

const FILTERS = [
  { value: 'ALL', label: 'Tous' },
  { value: 'OPEN', label: 'Ouverts' },
  { value: 'COMPLETED', label: 'Terminés' },
  { value: 'CANCELLED', label: 'Annulés' },
] as const;

export default function AdminRidesPage() {
  const toast = useToast();
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [detail, setDetail] = useState<Ride | null>(null);
  const [toCancel, setToCancel] = useState<Ride | null>(null);

  const fetchPage = useCallback(
    (cursor: unknown) => adminService.listRides({ status: filter === 'ALL' ? undefined : filter, cursor }),
    [filter],
  );
  const list = usePagedList<Ride>(fetchPage, filter, toast.error);

  const cancelRide = async () => {
    if (!toCancel) return;
    try {
      await rideService.cancelRide(toCancel.id);
      const cancelledAt = new Date();
      list.setItems((items) =>
        filter === 'OPEN'
          ? items.filter((r) => r.id !== toCancel.id)
          : items.map((r) => (r.id === toCancel.id ? { ...r, status: 'CANCELLED', cancelledAt, pendingCount: 0 } : r)),
      );
      toast.success('Trajet annulé', 'Les demandes et réservations associées ont été annulées.');
      setToCancel(null);
      setDetail(null);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Trajets"
        back="/admin"
        backLabel="Tableau de bord"
        actions={<SegmentedControl<StatusFilter> ariaLabel="Filtrer par statut" size="sm" options={FILTERS} value={filter} onChange={setFilter} />}
      />

      {list.loading ? (
        <SkeletonList count={4} />
      ) : list.items.length === 0 ? (
        <EmptyState icon="car" title="Aucun trajet" description={filter === 'ALL' ? 'Aucun trajet n’a encore été publié.' : 'Aucun trajet avec ce statut.'} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {list.items.map((r) => (
            <li key={r.id}>
              <RideCard
                ride={r}
                perspective="driver"
                footer={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm text-ink-soft">
                      {r.driverName} · <span className="tabular">{formatMoney(r.snapshot.calculatedTripCostCents)}</span>
                    </span>
                    <span className="flex gap-2">
                      {r.status === 'OPEN' && (
                        <Button variant="ghost" size="sm" leftIcon="x" onClick={() => setToCancel(r)}>
                          Annuler
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" onClick={() => setDetail(r)}>
                        Détails
                      </Button>
                    </span>
                  </div>
                }
              />
            </li>
          ))}
        </ul>
      )}

      {list.hasMore && !list.loading && (
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" onClick={() => void list.loadMore()} loading={list.loadingMore}>
            Voir plus
          </Button>
        </div>
      )}

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? `${detail.departure.city} → ${detail.destination.isMjs ? 'MJS' : detail.destination.city}` : ''}
        description={detail ? formatDateTime(detail.departureAt) : undefined}
        size="md"
        footer={
          detail?.status === 'OPEN' ? (
            <Button variant="danger" leftIcon="x" onClick={() => setToCancel(detail)}>
              Annuler ce trajet
            </Button>
          ) : undefined
        }
      >
        {detail && <RideDetail ride={detail} />}
      </Modal>

      <ConfirmDialog
        open={toCancel !== null}
        tone="danger"
        title="Annuler ce trajet ?"
        message={
          toCancel
            ? `Trajet de ${toCancel.driverName} du ${formatDateTime(toCancel.departureAt)}. Les demandes en attente et les réservations confirmées seront annulées. Action enregistrée dans le journal d’audit.`
            : undefined
        }
        confirmLabel="Annuler le trajet"
        cancelLabel="Retour"
        onConfirm={cancelRide}
        onCancel={() => setToCancel(null)}
      />
    </>
  );
}

function RideDetail({ ride }: { ride: Ride }) {
  const rows: Array<[string, string]> = [
    ['Conducteur', ride.driverName + (ride.vehicleLabel ? ` · ${ride.vehicleLabel}` : '')],
    ['Zone de départ', ride.departure.label],
    ['Destination', ride.destination.label],
    ['Distance routière', `${formatDistance(ride.snapshot.roadDistanceKm)}${ride.snapshot.distanceSource === 'ESTIMATED' ? ' (estimée)' : ''}`],
    [
      'Passagers',
      `${ride.seatsTaken}/${ride.seatsTotal} ${plural(ride.seatsTaken, 'confirmé', 'confirmés')} · ${ride.pendingCount} ${plural(ride.pendingCount, 'demande', 'demandes')} en attente`,
    ],
    ['Publié le', formatDateTime(ride.createdAt)],
  ];
  if (ride.completedAt) rows.push(['Clôturé le', formatDateTime(ride.completedAt)]);
  if (ride.cancelledAt) rows.push(['Annulé le', formatDateTime(ride.cancelledAt)]);
  if (ride.recurrenceGroupId) rows.push(['Récurrence', 'Occurrence d’un trajet récurrent']);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <StatusBadge kind="ride" status={ride.status} />
      </div>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <PriceSummary snapshot={ride.snapshot} title="Coût du trajet (paramètres figés)" />
    </div>
  );
}

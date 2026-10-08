/**
 * Paiements (§24-§29, §39) — suivi uniquement : le règlement se fait en dehors de l'application.
 * Conducteur : à recevoir / reçu / annulé / total, détail par trajet et par passager, validation (groupée).
 * Passager : total dû / réglé / en attente, détail par trajet, lecture seule.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCurrentUser } from '@/app/session';
import { formatDayLabel, formatMoney } from '@/domain/format';
import { paymentService, type Payment, type PaymentTotals } from '@/services';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Icon,
  PageHeader,
  PaymentCard,
  SegmentedControl,
  SkeletonList,
  StatCard,
  UserAvatar,
  useToast,
} from '@/ui';
import {
  applyStatus,
  groupPendingByPassenger,
  keyFigures,
  pendingIds,
  readPerspective,
  ridesCountLabel,
  safeLocalStorage,
  writePerspective,
  type PassengerGroup,
  type PaymentPerspective,
} from './paymentsModel';
import { usePagedList } from './usePagedList';

type DriverView = 'rides' | 'passengers';

type PendingAction =
  | { kind: 'receive-one'; payment: Payment }
  | { kind: 'receive-group'; group: PassengerGroup }
  | { kind: 'cancel'; payment: Payment };

const PERSPECTIVE_OPTIONS = [
  { value: 'driver', label: 'À recevoir', icon: 'car' },
  { value: 'passenger', label: 'À régler', icon: 'user' },
] as const;

const DRIVER_VIEW_OPTIONS = [
  { value: 'rides', label: 'Par trajet' },
  { value: 'passengers', label: 'Par passager' },
] as const;

const fetchTotals = (p: PaymentPerspective) => (p === 'driver' ? paymentService.totalsAsDriver() : paymentService.totalsAsPassenger());

export default function PaymentsPage() {
  const user = useCurrentUser();
  const toast = useToast();
  const hasVehicle = (user.vehicle.consumptionLPer100 ?? 0) > 0;
  const [perspective, setPerspective] = useState<PaymentPerspective>(
    () => readPerspective(safeLocalStorage()) ?? (hasVehicle ? 'driver' : 'passenger'),
  );
  const [driverView, setDriverView] = useState<DriverView>('rides');
  // Totaux étiquetés par point de vue : ceux d'un autre point de vue ne s'affichent pas (état de chargement dérivé).
  const [totalsState, setTotalsState] = useState<{ p: PaymentPerspective; t: PaymentTotals } | null>(null);
  // Point de vue dont le chargement des totaux a échoué : on affiche « — » au lieu d'un squelette infini.
  const [totalsFailed, setTotalsFailed] = useState<PaymentPerspective | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);
  const isDriver = perspective === 'driver';

  const fetchPage = useCallback(
    (cursor: unknown) => (isDriver ? paymentService.listAsDriver({ cursor }) : paymentService.listAsPassenger({ cursor })),
    [isDriver],
  );
  const list = usePagedList<Payment>(fetchPage, perspective, toast.error);

  /** Rafraîchit les totaux après une action (le serveur fait foi). */
  const refreshTotals = (p: PaymentPerspective) => {
    fetchTotals(p).then((t) => setTotalsState({ p, t }), toast.error);
  };

  useEffect(() => {
    let current = true;
    fetchTotals(perspective).then(
      (t) => current && setTotalsState({ p: perspective, t }),
      (e: unknown) => {
        if (!current) return;
        setTotalsFailed(perspective);
        toast.error(e);
      },
    );
    return () => {
      current = false;
    };
  }, [perspective, toast]);

  // La vue « par passager » doit couvrir TOUS les paiements en attente : on charge les pages restantes.
  const { hasMore, loading, loadAll } = list;
  useEffect(() => {
    if (isDriver && driverView === 'passengers' && hasMore && !loading) void loadAll();
  }, [isDriver, driverView, hasMore, loading, loadAll]);

  const groups = useMemo(() => groupPendingByPassenger(list.items), [list.items]);

  const changePerspective = (p: PaymentPerspective) => {
    setPerspective(p);
    writePerspective(safeLocalStorage(), p);
  };

  const markReceived = async (ids: string[], success: string) => {
    try {
      await paymentService.markReceived(ids);
      list.setItems((items) => applyStatus(items, ids, 'RECEIVED', new Date()));
      toast.success(success);
      setAction(null);
      refreshTotals('driver');
    } catch (e) {
      toast.error(e);
    }
  };

  const cancelPayment = async (payment: Payment) => {
    try {
      await paymentService.cancelPayment(payment.id);
      list.setItems((items) => applyStatus(items, [payment.id], 'CANCELLED', new Date()));
      toast.success('Paiement annulé');
      setAction(null);
      refreshTotals('driver');
    } catch (e) {
      toast.error(e);
    }
  };

  const totals = totalsState?.p === perspective ? totalsState.t : null;
  const figures = totals ?keyFigures(perspective, totals) : keyFigures(perspective, { pendingCents: 0, receivedCents: 0, cancelledCents: 0, totalCents: 0 });

  return (
    <>
      <PageHeader
        title="Paiements"
        subtitle="Suivi des participations aux frais de covoiturage."
        actions={
          <SegmentedControl<PaymentPerspective>
            ariaLabel="Point de vue"
            options={PERSPECTIVE_OPTIONS}
            value={perspective}
            onChange={changePerspective}
          />
        }
      />

      <div className="mb-6 flex items-start gap-3 rounded-card border border-line bg-sunken px-4 py-3 text-sm text-ink-soft">
        <Icon name="info" size={18} className="mt-0.5 shrink-0 text-muted" />
        <p>
          Le paiement se fait en dehors de l’application ; elle sert uniquement au suivi.
          {isDriver
            ? ' Marquez un paiement comme reçu une fois l’argent effectivement perçu.'
            : ' Seul le conducteur peut confirmer la réception de votre règlement.'}
        </p>
      </div>

      <section aria-label="Chiffres clés" className={`mb-8 grid gap-3 sm:grid-cols-2 ${isDriver ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {figures.map((f) => (
          <StatCard
            key={f.key}
            label={f.label}
            value={totals === null && totalsFailed === perspective ? '—' : formatMoney(f.cents)}
            hint={f.hint}
            icon={f.icon}
            tone={f.tone}
            loading={totals === null && totalsFailed !== perspective}
          />
        ))}
      </section>

      {isDriver && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold tracking-tight text-ink sm:text-lg">Détail</h2>
          <SegmentedControl<DriverView>
            ariaLabel="Regrouper les paiements"
            size="sm"
            options={DRIVER_VIEW_OPTIONS}
            value={driverView}
            onChange={setDriverView}
          />
        </div>
      )}
      {!isDriver && <h2 className="mb-4 font-display text-base font-semibold tracking-tight text-ink sm:text-lg">Détail par trajet</h2>}

      {list.loading ? (
        <SkeletonList count={4} />
      ) : isDriver && driverView === 'passengers' ? (
        <PassengerGroups
          groups={groups}
          loadingMore={list.loadingMore}
          onReceiveGroup={(group) => setAction({ kind: 'receive-group', group })}
        />
      ) : list.items.length === 0 ? (
        <EmptyState
          icon="wallet"
          title="Aucun paiement pour l’instant"
          description={
            isDriver
              ? 'Les paiements sont créés à la clôture de vos trajets, pour chaque passager confirmé.'
              : 'Vos participations apparaîtront ici après la clôture des trajets par le conducteur.'
          }
        />
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {list.items.map((p) => (
              <li key={p.id}>
                <PaymentCard
                  payment={p}
                  perspective={perspective}
                  actions={
                    isDriver && p.status === 'PENDING' ? (
                      <>
                        <Button variant="ghost" size="sm" leftIcon="x" onClick={() => setAction({ kind: 'cancel', payment: p })}>
                          Annuler
                        </Button>
                        <Button variant="secondary" size="sm" leftIcon="check" onClick={() => setAction({ kind: 'receive-one', payment: p })}>
                          Marquer reçu
                        </Button>
                      </>
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
          {list.hasMore && (
            <div className="mt-5 flex justify-center">
              <Button variant="secondary" onClick={() => void list.loadMore()} loading={list.loadingMore}>
                Voir plus
              </Button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={action?.kind === 'receive-one'}
        tone="dark"
        title="Marquer ce paiement comme reçu ?"
        message={
          action?.kind === 'receive-one'
            ? `${action.payment.passengerName} — ${formatMoney(action.payment.amountCents)} (${action.payment.rideLabel}, ${formatDayLabel(action.payment.rideDate)}). Ce statut est définitif.`
            : undefined
        }
        confirmLabel="Marquer reçu"
        onConfirm={() => (action?.kind === 'receive-one' ? markReceived([action.payment.id], 'Paiement marqué comme reçu') : undefined)}
        onCancel={() => setAction(null)}
      />

      <ConfirmDialog
        open={action?.kind === 'receive-group'}
        tone="dark"
        title={action?.kind === 'receive-group' ? `Tout marquer comme reçu pour ${action.group.passengerName} ?` : ''}
        message={
          action?.kind === 'receive-group'
            ? `${ridesCountLabel(action.group.payments.length)} pour un total de ${formatMoney(action.group.totalCents)}. Chaque paiement reste enregistré individuellement.`
            : undefined
        }
        confirmLabel="Tout marquer comme reçu"
        onConfirm={() =>
          action?.kind === 'receive-group'
            ? markReceived(pendingIds(action.group.payments), `Paiements de ${action.group.passengerName} marqués comme reçus`)
            : undefined
        }
        onCancel={() => setAction(null)}
      />

      <ConfirmDialog
        open={action?.kind === 'cancel'}
        tone="danger"
        title="Annuler ce paiement ?"
        message={
          action?.kind === 'cancel'
            ? `${action.payment.passengerName} ne vous devra plus ${formatMoney(action.payment.amountCents)} pour ${action.payment.rideLabel} (${formatDayLabel(action.payment.rideDate)}). Cette action est définitive.`
            : undefined
        }
        confirmLabel="Annuler le paiement"
        cancelLabel="Retour"
        onConfirm={() => (action?.kind === 'cancel' ? cancelPayment(action.payment) : undefined)}
        onCancel={() => setAction(null)}
      />
    </>
  );
}

function PassengerGroups({
  groups,
  loadingMore,
  onReceiveGroup,
}: {
  groups: PassengerGroup[];
  loadingMore: boolean;
  onReceiveGroup: (g: PassengerGroup) => void;
}) {
  if (groups.length === 0) {
    return loadingMore ? (
      <SkeletonList count={2} />
    ) : (
      <EmptyState icon="check" title="Aucun paiement en attente" description="Tous vos passagers sont à jour." />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {groups.map((g) => (
        <Card key={g.passengerId} padding="none" className="overflow-hidden">
          <div className="flex items-center gap-3 p-4">
            <UserAvatar name={g.passengerName} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.9375rem] font-medium text-ink">{g.passengerName}</p>
              <p className="text-sm text-muted">{ridesCountLabel(g.payments.length)} en attente</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Total</p>
              <p className="font-display text-xl font-semibold leading-tight text-ink tabular">{formatMoney(g.totalCents)}</p>
            </div>
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {g.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span className="min-w-0 truncate text-ink-soft">
                  <span className="font-medium text-ink">{formatDayLabel(p.rideDate)}</span> · {p.rideLabel}
                </span>
                <span className="shrink-0 font-medium text-ink tabular">{formatMoney(p.amountCents)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end border-t border-line bg-canvas/60 px-4 py-2.5">
            <Button variant="dark" size="sm" leftIcon="check" onClick={() => onReceiveGroup(g)}>
              Tout marquer comme reçu
            </Button>
          </div>
        </Card>
      ))}
      {loadingMore && <p className="text-sm text-muted lg:col-span-2">Chargement des paiements restants…</p>}
    </div>
  );
}

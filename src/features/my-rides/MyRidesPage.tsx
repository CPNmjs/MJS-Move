/**
 * Mes trajets (conducteur) : demandes à traiter, trajets à venir / historique paginés.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Ride } from '@/domain/types';
import { bookingService, rideService } from '@/services';
import {
  Button,
  ButtonLink,
  EmptyState,
  Icon,
  PageHeader,
  RideCard,
  Section,
  SkeletonList,
  TabPanel,
  Tabs,
  useToast,
} from '@/ui';
import { plural } from '@/domain/format';
import { appendUnique, ridesToClose, ridesWithPendingRequests, splitDriverRides } from './myRidesModel';

type TabId = 'upcoming' | 'history';

interface ListState {
  items: Ride[];
  cursor: unknown | null;
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
}

const EMPTY: ListState = { items: [], cursor: null, loading: true, loadingMore: false, error: false };

/** Liste paginée de trajets du conducteur (« voir plus »). */
function useDriverRides(upcoming: boolean) {
  const toast = useToast();
  const [state, setState] = useState<ListState>(EMPTY);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    rideService
      .listMyRidesAsDriver({ upcoming })
      .then((page) => {
        if (alive) setState({ items: page.items, cursor: page.nextCursor, loading: false, loadingMore: false, error: false });
      })
      .catch(() => {
        if (alive) setState({ ...EMPTY, loading: false, error: true });
      });
    return () => {
      alive = false;
    };
  }, [upcoming, attempt]);

  const loadMore = useCallback(async () => {
    if (state.cursor === null || state.loadingMore) return;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      const page = await rideService.listMyRidesAsDriver({ upcoming, cursor: state.cursor });
      setState((s) => ({ ...s, items: appendUnique(s.items, page.items), cursor: page.nextCursor, loadingMore: false }));
    } catch (e) {
      toast.error(e);
      setState((s) => ({ ...s, loadingMore: false }));
    }
  }, [state.cursor, state.loadingMore, upcoming, toast]);

  const reload = () => {
    setState(EMPTY);
    setAttempt((n) => n + 1);
  };

  return { ...state, loadMore, reload };
}

function RideList({
  list,
  items,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: {
  list: ReturnType<typeof useDriverRides>;
  /** Trajets à afficher (filtrés), la pagination reste celle de list. */
  items: Ride[];
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}) {
  if (list.loading) return <SkeletonList />;
  if (list.error) {
    return (
      <EmptyState
        icon="alert"
        title="Impossible de charger vos trajets"
        description="Vérifiez votre connexion puis réessayez."
        action={
          <Button variant="secondary" leftIcon="repeat" onClick={list.reload}>
            Réessayer
          </Button>
        }
      />
    );
  }
  if (items.length === 0 && list.cursor === null) return <EmptyState icon="car" title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {items.map((r) => (
          <RideCard key={r.id} ride={r} perspective="driver" to={`/my-rides/${r.id}`} />
        ))}
      </div>
      {list.cursor !== null && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={list.loadMore} loading={list.loadingMore} rightIcon="chevron-down">
            Voir plus
          </Button>
        </div>
      )}
    </div>
  );
}

export default function MyRidesPage() {
  const [tab, setTab] = useState<TabId>('upcoming');
  const upcoming = useDriverRides(true);
  const history = useDriverRides(false);
  const [pendingTotal, setPendingTotal] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    bookingService
      .countPendingRequestsForMe()
      .then((n) => {
        if (alive) setPendingTotal(n);
      })
      .catch(() => {
        /* compteur facultatif : la liste reste affichée */
      });
    return () => {
      alive = false;
    };
  }, []);

  const split = splitDriverRides(upcoming.items, history.items);
  const withPending = ridesWithPendingRequests(upcoming.items, history.items);
  const shownPending = withPending.reduce((s, r) => s + r.pendingCount, 0);
  const toClose = ridesToClose(history.items);
  const loadingLists = upcoming.loading || history.loading;

  return (
    <>
      <PageHeader
        title="Mes trajets"
        subtitle="Gérez vos trajets proposés, les demandes de vos collègues et la clôture."
        actions={
          <ButtonLink to="/offer" leftIcon="plus">
            Proposer un trajet
          </ButtonLink>
        }
      />

      <div className="space-y-8">
        {!loadingLists && withPending.length > 0 && (
          <Section
            title={
              <span className="inline-flex items-center gap-2">
                Demandes à traiter
                <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white tabular">{pendingTotal ?? shownPending}</span>
              </span>
            }
            description="Acceptez ou refusez les demandes de place depuis le détail du trajet."
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {withPending.map((r) => (
                <RideCard key={r.id} ride={r} perspective="driver" to={`/my-rides/${r.id}`} />
              ))}
            </div>
            {pendingTotal !== null && pendingTotal > shownPending && (
              <p className="text-sm text-muted">
                D’autres demandes concernent des trajets plus lointains : utilisez « Voir plus » ci-dessous.
              </p>
            )}
          </Section>
        )}

        {!loadingLists && toClose.length > 0 && (
          <div className="flex items-start gap-3 rounded-card border border-line bg-gold-soft/60 p-4 text-sm text-gold-ink">
            <Icon name="clock" size={18} className="mt-0.5 shrink-0" />
            <p>
              {toClose.length} {plural(toClose.length, 'trajet passé est encore ouvert', 'trajets passés sont encore ouverts')} : clôturez-
              {plural(toClose.length, 'le', 'les')} pour figer les participations et créer les paiements.{' '}
              <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setTab('history')}>
                Voir l’historique
              </button>
            </p>
          </div>
        )}

        <div>
          <Tabs<TabId>
            idPrefix="my-rides"
            ariaLabel="Mes trajets"
            tabs={[
              { id: 'upcoming', label: 'À venir' },
              { id: 'history', label: 'Historique', count: toClose.length > 0 ? toClose.length : undefined },
            ]}
            value={tab}
            onChange={setTab}
            className="mb-4"
          />
          <TabPanel idPrefix="my-rides" id="upcoming" active={tab === 'upcoming'}>
            <RideList
              list={upcoming}
              items={split.upcoming}
              emptyTitle="Aucun trajet à venir"
              emptyDescription="Proposez un trajet vers MJS : vos collègues pourront demander une place."
              emptyAction={
                <ButtonLink to="/offer" variant="secondary" leftIcon="plus">
                  Proposer un trajet
                </ButtonLink>
              }
            />
          </TabPanel>
          <TabPanel idPrefix="my-rides" id="history" active={tab === 'history'}>
            <RideList list={history} items={split.history} emptyTitle="Aucun trajet passé" emptyDescription="Vos trajets effectués, clôturés ou annulés apparaîtront ici." />
          </TabPanel>
        </div>
      </div>
    </>
  );
}

/**
 * Recherche de trajets (§10, §36) : période, filtre « destination MJS », résultats triés par
 * distance croissante depuis le domicile (tri effectué par `rideService.searchRides`).
 * L'état des filtres est conservé dans l'URL (?p=week&d=2026-10-09&mjs=1).
 */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { formatDate, formatDayLabel, plural } from '@/domain/format';
import { toDayKey } from '@/domain/recurrence';
import { rideService } from '@/services';
import {
  Button,
  ButtonLink,
  EmptyState,
  Icon,
  PageHeader,
  RideCard,
  SegmentedControl,
  SkeletonList,
  TextField,
  Toggle,
  cn,
  type SegmentedOption,
} from '@/ui';
import { LoadErrorState, OfflineNotice } from './feedback';
import { listedShareCents } from './rideDetailModel';
import { addDaysToDayKey, parsePeriod, periodRange, WEEK_DAYS, type SearchPeriod } from './searchPeriod';
import { useAsyncData } from './useAsyncData';

const PAGE_SIZE = 12;

const PERIOD_OPTIONS: ReadonlyArray<SegmentedOption<SearchPeriod>> = [
  { value: 'today', label: 'Aujourd’hui' },
  { value: 'tomorrow', label: 'Demain' },
  { value: 'week', label: '7 jours' },
  { value: 'date', label: 'Date', icon: 'calendar' },
];

function describePeriod(period: SearchPeriod, dateKey: string | null, today: string): string {
  switch (period) {
    case 'today':
      return 'aujourd’hui';
    case 'tomorrow':
      return `demain (${formatDayLabel(new Date(`${addDaysToDayKey(today, 1)}T12:00:00Z`))})`;
    case 'week':
      return `les ${WEEK_DAYS} prochains jours`;
    case 'date':
      return dateKey ? `le ${formatDate(new Date(`${dateKey}T12:00:00Z`), { long: true })}` : 'la date choisie';
  }
}

export default function SearchRidesPage() {
  const user = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const period = parsePeriod(params.get('p'));
  const dateKey = params.get('d');
  const mjsOnly = params.get('mjs') === '1';
  const [visible, setVisible] = useState(PAGE_SIZE);

  const update = (patch: Record<string, string | null>) => {
    setVisible(PAGE_SIZE);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };

  const [today] = useState(() => toDayKey(new Date()));
  const rangeValid = periodRange(period, dateKey) !== null;

  const results = useAsyncData(async () => {
    const range = periodRange(period, dateKey);
    if (!range) return null;
    return rideService.searchRides({ ...range, destinationIsMjsOnly: mjsOnly });
  }, [period, dateKey, mjsOnly]);

  const list = results.data ?? [];
  const shown = list.slice(0, visible);
  const homeCity = user.homeAddress?.city;

  return (
    <>
      <PageHeader
        title="Trouver un trajet"
        subtitle="Les trajets de vos collègues, du plus proche au plus éloigné de chez vous."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* Mobile : la barre basse n'a pas d'entrée « Mes trajets » (l'onglet Trajets porte le badge des demandes). */}
            <ButtonLink to="/my-rides" variant="secondary" leftIcon="car" className="lg:hidden">
              Mes trajets
            </ButtonLink>
            <ButtonLink to="/offer" variant="secondary" leftIcon="plus">
              Proposer un trajet
            </ButtonLink>
          </div>
        }
      />

      <OfflineNotice />

      <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
        {/* Filtres */}
        <aside className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-card lg:sticky lg:top-10" aria-label="Filtres">
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Quand ?</p>
            <SegmentedControl
              ariaLabel="Période"
              size="sm"
              fullWidth
              options={PERIOD_OPTIONS}
              value={period}
              onChange={(p) => update({ p, d: p === 'date' ? (dateKey ?? addDaysToDayKey(today, 1)) : null })}
            />
          </div>
          {period === 'date' && (
            <TextField
              label="Date du trajet"
              type="date"
              min={today}
              value={dateKey ?? ''}
              onChange={(e) => update({ d: e.target.value || null })}
              error={dateKey && !rangeValid ? 'Choisissez une date à partir d’aujourd’hui.' : undefined}
            />
          )}
          <Toggle
            checked={mjsOnly}
            onChange={(v) => update({ mjs: v ? '1' : null })}
            label="Destination MJS uniquement"
            description="Masque les trajets vers d’autres destinations."
          />
          <p className="flex items-start gap-2 rounded-[12px] bg-sunken p-3 text-xs leading-relaxed text-muted">
            <Icon name="map-pin" size={15} className="mt-px shrink-0 text-ink-soft" />
            <span>
              Distances mesurées <strong className="font-medium text-ink-soft">à vol d’oiseau depuis votre domicile</strong>
              {homeCity ? ` (${homeCity})` : ''} jusqu’au point de départ du conducteur.
            </span>
          </p>
        </aside>

        {/* Résultats */}
        <section aria-labelledby="results-title" aria-busy={results.loading || results.refreshing}>
          <h2 id="results-title" className="sr-only">
            Résultats
          </h2>
          {!rangeValid ? (
            <EmptyState icon="calendar" title="Choisissez une date" description="Sélectionnez un jour à partir d’aujourd’hui pour voir les trajets proposés." />
          ) : results.loading ? (
            <SkeletonList count={4} />
          ) : results.error && !results.data ? (
            <LoadErrorState error={results.error} onRetry={results.reload} title="Recherche impossible" />
          ) : list.length === 0 ? (
            <EmptyState
              icon="car"
              title={`Aucun trajet ${describePeriod(period, dateKey, today)}`}
              description={
                mjsOnly
                  ? 'Aucun collègue ne propose de trajet vers MJS sur cette période. Élargissez la période ou proposez le vôtre.'
                  : 'Aucun collègue ne propose de trajet sur cette période. Élargissez la période ou proposez le vôtre.'
              }
              action={
                <>
                  {period !== 'week' && (
                    <Button variant="secondary" onClick={() => update({ p: 'week', d: null })}>
                      Voir les 7 prochains jours
                    </Button>
                  )}
                  <ButtonLink to="/offer" variant="dark" leftIcon="plus">
                    Proposer un trajet
                  </ButtonLink>
                </>
              }
            />
          ) : (
            <>
              <p className="mb-3 text-sm text-muted" aria-live="polite">
                <span className="font-medium text-ink tabular">{list.length}</span> {plural(list.length, 'trajet', 'trajets')}{' '}
                {describePeriod(period, dateKey, today)}
                {mjsOnly ? ' vers MJS' : ''} · triés par distance
              </p>
              <ul className={cn('grid grid-cols-1 gap-3 2xl:grid-cols-2', results.refreshing && 'opacity-60 transition-opacity')}>
                {shown.map((r) => (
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
              {list.length > visible && (
                <div className="mt-5 flex justify-center">
                  <Button variant="secondary" rightIcon="chevron-down" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                    Voir plus ({list.length - visible} restant{list.length - visible > 1 ? 's' : ''})
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}

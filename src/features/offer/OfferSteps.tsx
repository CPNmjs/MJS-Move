/**
 * Contenu des étapes de l'assistant « Proposer un trajet ».
 * Aucune formule métier ici : tout vient de `offerWizard.ts` / `@/domain/*`.
 */
import { useState, type Dispatch, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Address, AppSettings, RideSnapshot, VehicleProfile } from '@/domain/types';
import { formatDate, formatDayLabel, formatMoney, formatTime, plural } from '@/domain/format';
import { formatDistance } from '@/domain/geo';
import { MAX_OCCURRENCES, toDayKey } from '@/domain/recurrence';
import type { SnapshotWarning } from '@/domain/pricing';
import { geoService } from '@/services';
import {
  AddressInput,
  Badge,
  Card,
  Icon,
  MoneyField,
  NumberField,
  PriceSummary,
  SegmentedControl,
  Skeleton,
  Spinner,
  TextField,
  cn,
  type IconName,
} from '@/ui';
import {
  maxSeatsFor,
  readyRoute,
  type DepartureDatesResult,
  type DepartureKind,
  type DestinationKind,
  type OfferAction,
  type OfferState,
  type ScheduleMode,
} from './offerWizard';

export interface StepProps {
  state: OfferState;
  dispatch: Dispatch<OfferAction>;
}

const searchAddress = (q: string, signal: AbortSignal) => geoService.searchAddress(q, signal);

/* ------------------------------------------------------------------ */

function StepIntro({ title, text }: { title: string; text?: string }) {
  return (
    <div className="mb-5">
      <h2 className="font-display text-lg font-semibold tracking-tight text-ink">{title}</h2>
      {text && <p className="mt-1 text-sm text-muted">{text}</p>}
    </div>
  );
}

function Notice({ tone, icon, children }: { tone: 'info' | 'warning' | 'danger'; icon?: IconName; children: ReactNode }) {
  const cls = {
    info: 'bg-info-soft text-info-ink',
    warning: 'bg-warning-soft text-warning-ink',
    danger: 'bg-danger-soft text-danger-ink',
  }[tone];
  return (
    <div className={cn('flex items-start gap-2.5 rounded-[12px] px-3.5 py-3 text-sm leading-relaxed', cls)} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon name={icon ?? (tone === 'info' ? 'info' : 'alert')} size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Distance routière recalculée à chaque changement de départ / destination (§7, §15). */
export function RouteInfo({ state, dispatch }: StepProps) {
  if (!state.departure || !state.destination) return null;
  const ready = readyRoute(state);
  if (ready) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-sunken px-3.5 py-3 text-sm" aria-live="polite">
        <Icon name="route" size={18} className="text-muted" />
        <span className="text-ink-soft">Distance routière</span>
        <span className="font-semibold text-ink tabular">{formatDistance(ready.km)}</span>
        {ready.source === 'ESTIMATED' && (
          <Badge tone="warning" icon="info">
            Estimée
          </Badge>
        )}
        {ready.source === 'ESTIMATED' && (
          <p className="w-full text-xs text-muted">
            Service d’itinéraire indisponible : distance estimée (vol d’oiseau × 1,3).{' '}
            <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => dispatch({ type: 'retryRoute' })}>
              Recalculer
            </button>
          </p>
        )}
      </div>
    );
  }
  if (state.route.status === 'error') {
    return (
      <Notice tone="danger">
        La distance routière n’a pas pu être calculée.{' '}
        <button type="button" className="font-semibold underline underline-offset-2" onClick={() => dispatch({ type: 'retryRoute' })}>
          Réessayer
        </button>
      </Notice>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-[12px] bg-sunken px-3.5 py-3 text-sm text-muted" aria-live="polite">
      <Spinner size={16} label={null} />
      Calcul de la distance routière…
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Départ                                                           */
/* ------------------------------------------------------------------ */

export function DepartureStep({ state, dispatch, homeAddress }: StepProps & { homeAddress: Address | null }) {
  const options: Array<{ value: DepartureKind; label: string; icon: IconName }> = [
    ...(homeAddress ? [{ value: 'HOME' as const, label: 'Domicile', icon: 'home' as const }] : []),
    { value: 'PARK_AND_RIDE', label: 'Parking relais', icon: 'car' },
    { value: 'OTHER', label: 'Autre', icon: 'map-pin' },
  ];
  const label =
    state.departureKind === 'PARK_AND_RIDE'
      ? 'Adresse du parking relais'
      : state.departureKind === 'HOME'
        ? 'Adresse de départ (domicile)'
        : 'Adresse ou point de rendez-vous';

  const onAddress = (address: Address | null) => {
    if (state.departureKind === 'HOME' && address !== homeAddress) {
      dispatch({ type: 'setDepartureKind', kind: 'OTHER', homeAddress });
    }
    dispatch({ type: 'setDeparture', address });
  };

  return (
    <div className="space-y-4">
      <StepIntro title="D’où partez-vous ?" text="Votre domicile est proposé par défaut ; vous pouvez partir d’un parking relais ou d’un autre point de rendez-vous." />
      <SegmentedControl
        ariaLabel="Type de point de départ"
        options={options}
        value={state.departureKind}
        onChange={(kind) => dispatch({ type: 'setDepartureKind', kind, homeAddress })}
        fullWidth
      />
      <AddressInput
        label={label}
        value={state.departure}
        onChange={onAddress}
        search={searchAddress}
        quickPicks={homeAddress ? [{ label: 'Mon domicile', address: homeAddress, icon: 'home' }] : undefined}
        hint={
          state.departureKind === 'HOME'
            ? 'Confidentialité : seule votre commune est visible des collègues.'
            : 'Le point de départ est affiché arrondi (~100 m) aux collègues.'
        }
      />
      <RouteInfo state={state} dispatch={dispatch} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Destination                                                      */
/* ------------------------------------------------------------------ */

export function DestinationStep({
  state,
  dispatch,
  settingsError,
  onRetrySettings,
}: StepProps & { settingsError: boolean; onRetrySettings: () => void }) {
  const options: Array<{ value: DestinationKind; label: string; icon: IconName }> = [
    { value: 'MJS', label: 'MJS', icon: 'flag' },
    { value: 'OTHER', label: 'Autre destination', icon: 'map-pin' },
  ];
  return (
    <div className="space-y-4">
      <StepIntro title="Où allez-vous ?" text="La destination MJS est prédéfinie par l’administration." />
      <SegmentedControl
        ariaLabel="Type de destination"
        options={options}
        value={state.destinationKind}
        onChange={(kind) => dispatch({ type: 'setDestinationKind', kind })}
        fullWidth
      />
      {state.destinationKind === 'MJS' ? (
        state.mjsAddress ? (
          <Card className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-brand text-white">
              <Icon name="flag" size={18} />
            </span>
            <div className="min-w-0">
              <p className="font-medium text-ink">Manufacture Joaillière Suisse</p>
              <p className="text-sm text-muted">{state.mjsAddress.label}</p>
            </div>
          </Card>
        ) : settingsError ? (
          <Notice tone="danger">
            Impossible de charger l’adresse MJS.{' '}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={onRetrySettings}>
              Réessayer
            </button>
          </Notice>
        ) : (
          <Skeleton className="h-[74px] w-full rounded-card" />
        )
      ) : (
        <AddressInput
          label="Adresse de destination"
          value={state.destination}
          onChange={(address) => dispatch({ type: 'setDestination', address })}
          search={searchAddress}
          quickPicks={state.mjsAddress ? [{ label: 'MJS', address: state.mjsAddress, icon: 'flag' }] : undefined}
        />
      )}
      <RouteInfo state={state} dispatch={dispatch} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Date / heure                                                     */
/* ------------------------------------------------------------------ */

const WEEKDAYS: ReadonlyArray<{ day: number; short: string; long: string }> = [
  { day: 1, short: 'Lu', long: 'Lundi' },
  { day: 2, short: 'Ma', long: 'Mardi' },
  { day: 3, short: 'Me', long: 'Mercredi' },
  { day: 4, short: 'Je', long: 'Jeudi' },
  { day: 5, short: 'Ve', long: 'Vendredi' },
  { day: 6, short: 'Sa', long: 'Samedi' },
  { day: 7, short: 'Di', long: 'Dimanche' },
];

const PREVIEW_COUNT = 6;

export function ScheduleStep({ state, dispatch, occurrences }: StepProps & { occurrences: DepartureDatesResult }) {
  const s = state.schedule;
  const [today] = useState(() => toDayKey(new Date()));
  const modeOptions: Array<{ value: ScheduleMode; label: string; icon: IconName }> = [
    { value: 'ONCE', label: 'Trajet unique', icon: 'calendar' },
    { value: 'RECURRING', label: 'Récurrent', icon: 'repeat' },
  ];
  const n = occurrences.dates.length;
  const lastDate = occurrences.dates[n - 1];
  return (
    <div className="space-y-4">
      <StepIntro title="Quand partez-vous ?" text="Un trajet récurrent crée un trajet indépendant par jour : passagers et paiements sont gérés séparément." />
      <SegmentedControl
        ariaLabel="Type de trajet"
        options={modeOptions}
        value={s.mode}
        onChange={(mode) => dispatch({ type: 'setSchedule', patch: { mode } })}
        fullWidth
      />

      {s.mode === 'ONCE' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Date"
            type="date"
            min={today}
            value={s.date}
            onChange={(e) => dispatch({ type: 'setSchedule', patch: { date: e.target.value } })}
            leftIcon="calendar"
          />
          <TextField
            label="Heure de départ"
            type="time"
            step={300}
            value={s.time}
            onChange={(e) => dispatch({ type: 'setSchedule', patch: { time: e.target.value } })}
            leftIcon="clock"
          />
        </div>
      ) : (
        <>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">Jours de départ</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((w) => {
                const on = s.weekdays.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    aria-pressed={on}
                    aria-label={w.long}
                    onClick={() => dispatch({ type: 'toggleWeekday', day: w.day })}
                    className={cn(
                      'h-11 rounded-[10px] text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                      on ? 'bg-ink text-white' : 'border border-line-strong bg-surface text-ink-soft hover:bg-sunken',
                    )}
                  >
                    {w.short}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <TextField
            label="Heure de départ"
            type="time"
            step={300}
            value={s.time}
            onChange={(e) => dispatch({ type: 'setSchedule', patch: { time: e.target.value } })}
            leftIcon="clock"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Du"
              type="date"
              min={today}
              value={s.startDate}
              onChange={(e) => dispatch({ type: 'setSchedule', patch: { startDate: e.target.value } })}
              leftIcon="calendar"
            />
            <TextField
              label="Au (inclus)"
              type="date"
              min={s.startDate || today}
              value={s.endDate}
              onChange={(e) => dispatch({ type: 'setSchedule', patch: { endDate: e.target.value } })}
              leftIcon="calendar"
            />
          </div>
          <div className="rounded-[12px] bg-sunken px-3.5 py-3 text-sm" aria-live="polite">
            <p className="font-medium text-ink">
              {n === 0 ? 'Aucun trajet à venir sur cette période' : `${n} ${plural(n, 'trajet sera créé', 'trajets seront créés')}`}
            </p>
            {n > 0 && (
              <p className="mt-1 text-muted">
                {occurrences.dates.slice(0, PREVIEW_COUNT).map(formatDayLabel).join(' · ')}
                {n > PREVIEW_COUNT && lastDate && ` … jusqu’au ${formatDate(lastDate)}`}
              </p>
            )}
            {occurrences.truncated && (
              <p className="mt-2 text-warning-ink">
                Limité à {MAX_OCCURRENCES} trajets par publication : réduisez la période ou publiez la suite plus tard.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Places                                                           */
/* ------------------------------------------------------------------ */

export function SeatsStep({ state, dispatch, vehicle }: StepProps & { vehicle: VehicleProfile }) {
  const max = maxSeatsFor(vehicle.maxPassengers);
  return (
    <div className="space-y-4">
      <StepIntro title="Combien de places proposez-vous ?" text="Nombre de passagers que vous pouvez accueillir (vous n’êtes pas compté)." />
      <div className="max-w-xs">
        <NumberField
          label="Places passagers"
          value={state.seats}
          onChange={(seats) => dispatch({ type: 'setSeats', seats })}
          min={1}
          max={max}
          stepper
          hint={vehicle.maxPassengers ? `Capacité déclarée de votre véhicule : ${vehicle.maxPassengers}.` : `Maximum ${max} places.`}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Frais                                                            */
/* ------------------------------------------------------------------ */

export function FeesStep({ state, dispatch, settings, lastTollCents }: StepProps & { settings: AppSettings | null; lastTollCents: number | null }) {
  return (
    <div className="space-y-4">
      <StepIntro
        title="Frais du trajet"
        text="Le carburant et la part de parking sont calculés automatiquement. Indiquez seulement le péage éventuel (aller simple)."
      />
      <div className="max-w-xs">
        <MoneyField
          label="Péage"
          valueCents={state.tollCents}
          onChangeCents={(cents) => dispatch({ type: 'setToll', cents })}
          minCents={0}
          hint={lastTollCents !== null && lastTollCents > 0 ? `Pré-rempli avec votre dernier péage (${formatMoney(lastTollCents)}).` : 'Laissez 0 s’il n’y a pas de péage.'}
        />
      </div>
      {settings && !settings.includeToll && (
        <Notice tone="info">Le péage n’est actuellement pas inclus dans le calcul par l’administration MJS.</Notice>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 6. Résumé                                                           */
/* ------------------------------------------------------------------ */

function RecapRow({ icon, label, value }: { icon: IconName; label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Icon name={icon} size={18} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        <div className="text-sm font-medium text-ink">{value}</div>
      </div>
    </div>
  );
}

function scheduleLabel(state: OfferState, occurrences: DepartureDatesResult): string {
  const first = occurrences.dates[0];
  if (!first) return '—';
  if (state.schedule.mode === 'ONCE') return `${formatDate(first, { long: true })} à ${formatTime(first)}`;
  const days = WEEKDAYS.filter((w) => state.schedule.weekdays.includes(w.day))
    .map((w) => w.long.toLowerCase())
    .join(', ');
  const n = occurrences.dates.length;
  return `${days} à ${formatTime(first)} — ${n} ${plural(n, 'trajet', 'trajets')}`;
}

export function Recap({ state, occurrences, onEdit }: { state: OfferState; occurrences: DepartureDatesResult; onEdit: (step: number) => void }) {
  const route = readyRoute(state);
  const editBtn = (step: number, what: string) => (
    <button type="button" onClick={() => onEdit(step)} className="ml-2 text-xs font-medium text-muted underline underline-offset-2 hover:text-ink" aria-label={`Modifier ${what}`}>
      Modifier
    </button>
  );
  return (
    <Card padding="sm" className="divide-y divide-line px-4">
      <RecapRow icon="map-pin" label="Départ" value={<>{state.departure?.label ?? '—'}{editBtn(0, 'le départ')}</>} />
      <RecapRow
        icon="flag"
        label="Destination"
        value={<>{state.destinationKind === 'MJS' ? 'MJS' : (state.destination?.label ?? '—')}{editBtn(1, 'la destination')}</>}
      />
      <RecapRow icon="route" label="Distance routière" value={route ? `${formatDistance(route.km)}${route.source === 'ESTIMATED' ? ' (estimée)' : ''}` : '—'} />
      <RecapRow icon="calendar" label="Départ prévu" value={<>{scheduleLabel(state, occurrences)}{editBtn(2, 'la date')}</>} />
      <RecapRow icon="seat" label="Places" value={<>{state.seats ?? '—'}{editBtn(3, 'les places')}</>} />
    </Card>
  );
}

const WARNING_TEXT: Record<Exclude<SnapshotWarning, 'PARKING_CAPPED'>, string> = {
  CONSUMPTION_MISSING: 'La consommation de votre véhicule n’est pas renseignée : le carburant est compté à 0.',
  PARKING_MISSING: 'Aucun coût annuel de parking n’est renseigné : la part de parking est comptée à 0.',
};

export function SummaryStep({
  state,
  dispatch,
  occurrences,
  snapshot,
  warnings,
  settings,
}: StepProps & { occurrences: DepartureDatesResult; snapshot: RideSnapshot | null; warnings: SnapshotWarning[]; settings: AppSettings | null }) {
  return (
    <div className="space-y-4">
      <StepIntro title="Résumé" text="Vérifiez le détail du coût : ces paramètres seront figés à la publication." />
      <Recap state={state} occurrences={occurrences} onEdit={(step) => dispatch({ type: 'goTo', step })} />
      {warnings.map((w) =>
        w === 'PARKING_CAPPED' ? (
          snapshot?.parkingCapApplied ? (
            <Notice key={w} tone="info">
              Parking plafonné à {formatMoney(snapshot.annualParkingCostUsedCents)}/an (règle MJS) : votre coût de parking déclaré
              dépasse le plafond fixé par MJS, le calcul retient le plafond.
            </Notice>
          ) : null
        ) : (
          <Notice key={w} tone="warning">
            {WARNING_TEXT[w]}{' '}
            <Link to="/profile" className="font-semibold underline underline-offset-2">
              Compléter mon profil
            </Link>
          </Notice>
        ),
      )}
      {snapshot && settings ? (
        <PriceSummary
          snapshot={snapshot}
          includeParking={settings.includeParking}
          includeToll={settings.includeToll}
          title={occurrences.dates.length > 1 ? 'Coût de chaque trajet' : 'Coût du trajet'}
          explanationOpen
        />
      ) : (
        <RouteInfo state={state} dispatch={dispatch} />
      )}
      {snapshot && (
        <p className="text-xs text-muted">
          Ce coût est partagé entre les passagers confirmés (vous n’êtes pas compté). Chacun voit sa participation estimée avant de
          demander une place.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 7. Publication                                                      */
/* ------------------------------------------------------------------ */

const LIST_MAX = 10;

export function PublishStep({
  state,
  dispatch,
  occurrences,
  snapshot,
}: StepProps & { occurrences: DepartureDatesResult; snapshot: RideSnapshot | null }) {
  const n = occurrences.dates.length;
  return (
    <div className="space-y-4">
      <StepIntro
        title={n > 1 ? `Publier ${n} trajets` : 'Publier le trajet'}
        text="Vos collègues pourront demander une place ; vous accepterez ou refuserez chaque demande."
      />
      <Recap state={state} occurrences={occurrences} onEdit={(step) => dispatch({ type: 'goTo', step })} />
      {snapshot && (
        <Card tone="sunken" className="flex items-center justify-between gap-4">
          <span className="text-sm text-ink-soft">{n > 1 ? 'Coût de chaque trajet' : 'Coût du trajet'}</span>
          <span className="font-display text-lg font-semibold text-ink tabular">{formatMoney(snapshot.calculatedTripCostCents)}</span>
        </Card>
      )}
      {n > 1 && (
        <div>
          <p className="mb-2 text-sm font-medium text-ink">Dates</p>
          <ul className="flex flex-wrap gap-1.5">
            {occurrences.dates.slice(0, LIST_MAX).map((d) => (
              <li key={d.getTime()}>
                <Badge tone="neutral">{formatDayLabel(d)}</Badge>
              </li>
            ))}
            {n > LIST_MAX && (
              <li>
                <Badge tone="neutral">+ {n - LIST_MAX} autres</Badge>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

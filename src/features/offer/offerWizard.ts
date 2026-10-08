/**
 * Assistant « Proposer un trajet » (§7-§9, §15-§18, §38) — état, réducteur et validations PURS.
 * Aucune dépendance React / Firebase : testable avec Vitest (voir offerWizard.test.ts).
 * Les calculs métier passent exclusivement par `@/domain/*`.
 */
import type { Address, AppSettings, RideSnapshot, VehicleProfile } from '@/domain/types';
import { haversineKm } from '@/domain/geo';
import { buildRideSnapshot, getSnapshotWarnings, type SnapshotWarning } from '@/domain/pricing';
import { expandRecurrence, MAX_OCCURRENCES, parisLocalToDate, parseTime, toDayKey } from '@/domain/recurrence';

/** Nombre maximal de places proposées (aligné sur `MAX_SEATS` du service). */
export const MAX_SEATS_PER_RIDE = 8;
/** Places proposées par défaut quand le véhicule ne précise rien. */
export const DEFAULT_SEATS = 3;
/** Heure de départ proposée par défaut. */
export const DEFAULT_TIME = '07:30';
/** Durée par défaut d'une période récurrente (jours). */
export const DEFAULT_RECURRENCE_DAYS = 27;
/** En deçà (km, vol d'oiseau), départ et destination sont considérés identiques. */
export const SAME_PLACE_KM = 0.2;

export const OFFER_STEPS = [
  { id: 'departure', label: 'Départ' },
  { id: 'destination', label: 'Destination' },
  { id: 'schedule', label: 'Date et heure' },
  { id: 'seats', label: 'Places' },
  { id: 'fees', label: 'Frais' },
  { id: 'summary', label: 'Résumé' },
  { id: 'publish', label: 'Publication' },
] as const;

export type OfferStepId = (typeof OFFER_STEPS)[number]['id'];
export const LAST_STEP = OFFER_STEPS.length - 1;

/** Type de point de départ : purement indicatif (libellés), l'adresse reste toujours modifiable. */
export type DepartureKind = 'HOME' | 'PARK_AND_RIDE' | 'OTHER';
export type DestinationKind = 'MJS' | 'OTHER';
export type ScheduleMode = 'ONCE' | 'RECURRING';

export interface ScheduleState {
  mode: ScheduleMode;
  /** Trajet unique : jour 'YYYY-MM-DD' (heure de Paris). */
  date: string;
  /** Heure 'HH:mm' (commune aux deux modes). */
  time: string;
  /** Récurrent : jours ISO 1 = lundi … 7 = dimanche. */
  weekdays: number[];
  startDate: string;
  endDate: string;
}

export type RouteState =
  | { status: 'idle' }
  | { status: 'loading'; key: string }
  | { status: 'ready'; key: string; km: number; source: 'ROUTING' | 'ESTIMATED' }
  | { status: 'error'; key: string };

export interface OfferState {
  step: number;
  departureKind: DepartureKind;
  departure: Address | null;
  destinationKind: DestinationKind;
  destination: Address | null;
  /** Adresse MJS (paramètres admin), mémorisée pour revenir au choix « MJS ». */
  mjsAddress: Address | null;
  schedule: ScheduleState;
  seats: number | null;
  tollCents: number | null;
  route: RouteState;
  /** Incrémenté pour relancer le calcul d'itinéraire (bouton « Réessayer »). */
  routeAttempt: number;
}

export interface OfferInit {
  homeAddress: Address | null;
  lastTollCents: number | null;
  maxPassengers: number | null;
  now?: Date;
}

/* ------------------------------------------------------------------ */
/* Utilitaires calendaires (jours 'YYYY-MM-DD')                        */
/* ------------------------------------------------------------------ */

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDayKey(dayKey: string): boolean {
  const m = DAY_KEY_RE.exec(dayKey);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() + 1 === Number(m[2]) && d.getUTCDate() === Number(m[3]);
}

/** Ajoute `days` jours calendaires à une clé de jour. */
export function addDays(dayKey: string, days: number): string {
  const m = DAY_KEY_RE.exec(dayKey);
  if (!m) return dayKey;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/** Midi (heure de Paris) du jour donné — instant sûr pour désigner une date calendaire. */
function noonOf(dayKey: string): Date {
  return parisLocalToDate(dayKey, '12:00');
}

/** Places par défaut : capacité du véhicule bornée à [1, 8]. */
export function defaultSeats(maxPassengers: number | null): number {
  if (maxPassengers === null || !Number.isFinite(maxPassengers) || maxPassengers < 1) return DEFAULT_SEATS;
  return Math.min(MAX_SEATS_PER_RIDE, Math.floor(maxPassengers));
}

/** Nombre de places maximum autorisé pour ce véhicule. */
export function maxSeatsFor(maxPassengers: number | null): number {
  if (maxPassengers === null || !Number.isFinite(maxPassengers) || maxPassengers < 1) return MAX_SEATS_PER_RIDE;
  return Math.min(MAX_SEATS_PER_RIDE, Math.floor(maxPassengers));
}

export function createInitialOfferState({ homeAddress, lastTollCents, maxPassengers, now = new Date() }: OfferInit): OfferState {
  const tomorrow = addDays(toDayKey(now), 1);
  return {
    step: 0,
    departureKind: homeAddress ? 'HOME' : 'OTHER',
    departure: homeAddress,
    destinationKind: 'MJS',
    destination: null,
    mjsAddress: null,
    schedule: {
      mode: 'ONCE',
      date: tomorrow,
      time: DEFAULT_TIME,
      weekdays: [1, 2, 3, 4, 5],
      startDate: tomorrow,
      endDate: addDays(tomorrow, DEFAULT_RECURRENCE_DAYS),
    },
    seats: defaultSeats(maxPassengers),
    tollCents: lastTollCents !== null && lastTollCents >= 0 ? lastTollCents : 0,
    route: { status: 'idle' },
    routeAttempt: 0,
  };
}

/* ------------------------------------------------------------------ */
/* Itinéraire                                                          */
/* ------------------------------------------------------------------ */

/** Clé identifiant un couple départ/destination (change ⇒ distance à recalculer). */
export function routeKey(departure: Address | null, destination: Address | null): string | null {
  if (!departure || !destination) return null;
  const p = (a: Address) => `${a.location.lat.toFixed(6)},${a.location.lng.toFixed(6)}`;
  return `${p(departure)}>${p(destination)}`;
}

/** Distance routière disponible pour le couple courant ? */
export function readyRoute(state: OfferState): Extract<RouteState, { status: 'ready' }> | null {
  const key = routeKey(state.departure, state.destination);
  return state.route.status === 'ready' && state.route.key === key ? state.route : null;
}

/* ------------------------------------------------------------------ */
/* Récurrence → dates                                                  */
/* ------------------------------------------------------------------ */

export interface DepartureDatesResult {
  dates: Date[];
  /** true si la période contenait plus de {@link MAX_OCCURRENCES} occurrences (liste tronquée). */
  truncated: boolean;
}

/** Instants de départ correspondant à la planification (occurrences passées exclues). */
export function computeDepartureDates(schedule: ScheduleState, now: Date = new Date()): DepartureDatesResult {
  if (!parseTime(schedule.time)) return { dates: [], truncated: false };
  if (schedule.mode === 'ONCE') {
    if (!isValidDayKey(schedule.date)) return { dates: [], truncated: false };
    const d = parisLocalToDate(schedule.date, schedule.time);
    return { dates: d.getTime() > now.getTime() ? [d] : [], truncated: false };
  }
  if (!isValidDayKey(schedule.startDate) || !isValidDayKey(schedule.endDate)) return { dates: [], truncated: false };
  const input = {
    startDate: noonOf(schedule.startDate),
    endDate: noonOf(schedule.endDate),
    weekdays: schedule.weekdays,
    time: schedule.time,
  };
  const dates = expandRecurrence(input, now);
  let truncated = false;
  const last = dates[dates.length - 1];
  if (dates.length >= MAX_OCCURRENCES && last) {
    // Reste-t-il des occurrences strictement après la dernière retenue ?
    truncated = expandRecurrence({ ...input, startDate: last }, new Date(last.getTime() + 1)).length > 0;
  }
  return { dates, truncated };
}

/* ------------------------------------------------------------------ */
/* Validation des étapes                                               */
/* ------------------------------------------------------------------ */

/** Message d'erreur bloquant de l'étape `step`, ou null si elle est valide. */
export function validateStep(state: OfferState, step: number, now: Date = new Date()): string | null {
  const id = OFFER_STEPS[step]?.id;
  switch (id) {
    case 'departure':
      return state.departure ? null : 'Choisissez un point de départ dans la liste des suggestions.';
    case 'destination': {
      if (!state.destination) {
        return state.destinationKind === 'MJS'
          ? "L'adresse MJS n'est pas encore chargée."
          : 'Choisissez une destination dans la liste des suggestions.';
      }
      if (state.departure && haversineKm(state.departure.location, state.destination.location) < SAME_PLACE_KM) {
        return 'La destination est identique au point de départ.';
      }
      return null;
    }
    case 'schedule': {
      const s = state.schedule;
      if (!parseTime(s.time)) return 'Indiquez une heure de départ valide (HH:MM).';
      if (s.mode === 'ONCE') {
        if (!isValidDayKey(s.date)) return 'Indiquez une date de départ valide.';
        return computeDepartureDates(s, now).dates.length > 0 ? null : 'Le départ doit être dans le futur.';
      }
      if (s.weekdays.length === 0) return 'Sélectionnez au moins un jour de la semaine.';
      if (!isValidDayKey(s.startDate) || !isValidDayKey(s.endDate)) return 'Indiquez une période valide.';
      if (s.endDate < s.startDate) return 'La date de fin doit suivre la date de début.';
      return computeDepartureDates(s, now).dates.length > 0
        ? null
        : 'Aucune occurrence à venir sur cette période pour les jours choisis.';
    }
    case 'seats': {
      if (state.seats === null || !Number.isInteger(state.seats) || state.seats < 1) return 'Proposez au moins une place.';
      if (state.seats > MAX_SEATS_PER_RIDE) return `Au maximum ${MAX_SEATS_PER_RIDE} places.`;
      return null;
    }
    case 'fees':
      return state.tollCents !== null && state.tollCents < 0 ? 'Le péage ne peut pas être négatif.' : null;
    case 'summary':
    case 'publish': {
      for (let i = 0; i < OFFER_STEPS.findIndex((x) => x.id === 'summary'); i++) {
        const err = validateStep(state, i, now);
        if (err) return err;
      }
      const route = readyRoute(state);
      if (!route) {
        return state.route.status === 'error'
          ? 'La distance routière n’a pas pu être calculée. Réessayez.'
          : 'Calcul de la distance routière en cours…';
      }
      return route.km > 0 ? null : 'Distance routière nulle : vérifiez les adresses.';
    }
    default:
      return null;
  }
}

/** Le conducteur peut-il passer à l'étape suivante ? */
export function canProceed(state: OfferState, now: Date = new Date()): boolean {
  return validateStep(state, state.step, now) === null;
}

/* ------------------------------------------------------------------ */
/* Résumé / brouillon                                                  */
/* ------------------------------------------------------------------ */

export type SnapshotSettingsInput = Parameters<typeof buildRideSnapshot>[0]['settings'];
export type SnapshotVehicleInput = Pick<VehicleProfile, 'consumptionLPer100' | 'annualParkingCostCents'>;

/** Aperçu du snapshot (§17-§18) tel qu'il sera figé à la publication, ou null si la distance n'est pas connue. */
export function previewSnapshot(
  state: OfferState,
  settings: SnapshotSettingsInput,
  vehicle: SnapshotVehicleInput,
): RideSnapshot | null {
  const route = readyRoute(state);
  if (!route) return null;
  return buildRideSnapshot({
    settings,
    vehicle,
    roadDistanceKm: route.km,
    distanceSource: route.source,
    tollCents: state.tollCents ?? 0,
  });
}

export function snapshotWarnings(settings: SnapshotSettingsInput, vehicle: SnapshotVehicleInput): SnapshotWarning[] {
  return getSnapshotWarnings({ settings, vehicle });
}

/** Le profil véhicule permet-il de publier (consommation renseignée) ? */
export function hasConsumption(vehicle: Pick<VehicleProfile, 'consumptionLPer100'>): boolean {
  const c = vehicle.consumptionLPer100;
  return c !== null && Number.isFinite(c) && c > 0;
}

export interface OfferDraft {
  departure: Address;
  destination: Address;
  destinationIsMjs: boolean;
  departureDates: Date[];
  seatsTotal: number;
  tollCents: number;
  roadDistanceKm: number;
  distanceSource: 'ROUTING' | 'ESTIMATED';
}

/** Brouillon prêt pour `rideService.publishRides`, ou null si l'assistant n'est pas complet. */
export function buildDraft(state: OfferState, now: Date = new Date()): OfferDraft | null {
  if (validateStep(state, LAST_STEP, now)) return null;
  const route = readyRoute(state);
  const { dates } = computeDepartureDates(state.schedule, now);
  if (!route || !state.departure || !state.destination || state.seats === null || dates.length === 0) return null;
  return {
    departure: state.departure,
    destination: state.destination,
    destinationIsMjs: state.destinationKind === 'MJS',
    departureDates: dates,
    seatsTotal: state.seats,
    tollCents: Math.max(0, state.tollCents ?? 0),
    roadDistanceKm: route.km,
    distanceSource: route.source,
  };
}

/* ------------------------------------------------------------------ */
/* Réducteur                                                           */
/* ------------------------------------------------------------------ */

export type OfferAction =
  | { type: 'setDepartureKind'; kind: DepartureKind; homeAddress: Address | null }
  | { type: 'setDeparture'; address: Address | null }
  | { type: 'setDestinationKind'; kind: DestinationKind }
  | { type: 'setDestination'; address: Address | null }
  | { type: 'mjsLoaded'; address: Address }
  | { type: 'setSchedule'; patch: Partial<ScheduleState> }
  | { type: 'toggleWeekday'; day: number }
  | { type: 'setSeats'; seats: number | null }
  | { type: 'setToll'; cents: number | null }
  | { type: 'routeLoading'; key: string }
  | { type: 'routeResolved'; key: string; km: number; source: 'ROUTING' | 'ESTIMATED' }
  | { type: 'routeFailed'; key: string }
  | { type: 'retryRoute' }
  | { type: 'next'; now?: Date }
  | { type: 'back' }
  | { type: 'goTo'; step: number };

/** Réinitialise l'itinéraire si le couple départ/destination a changé. */
function withRouteCheck(prev: OfferState, next: OfferState): OfferState {
  const before = routeKey(prev.departure, prev.destination);
  const after = routeKey(next.departure, next.destination);
  return before === after ? next : { ...next, route: { status: 'idle' } };
}

export function offerReducer(state: OfferState, action: OfferAction): OfferState {
  switch (action.type) {
    case 'setDepartureKind': {
      if (action.kind === state.departureKind) return state;
      const departure = action.kind === 'HOME' ? action.homeAddress : state.departureKind === 'HOME' ? null : state.departure;
      return withRouteCheck(state, { ...state, departureKind: action.kind, departure });
    }
    case 'setDeparture':
      return withRouteCheck(state, { ...state, departure: action.address });
    case 'setDestinationKind': {
      if (action.kind === state.destinationKind) return state;
      const destination = action.kind === 'MJS' ? state.mjsAddress : null;
      return withRouteCheck(state, { ...state, destinationKind: action.kind, destination });
    }
    case 'setDestination':
      return withRouteCheck(state, { ...state, destination: action.address });
    case 'mjsLoaded': {
      const next = { ...state, mjsAddress: action.address };
      if (state.destinationKind === 'MJS') next.destination = action.address;
      return withRouteCheck(state, next);
    }
    case 'setSchedule':
      return { ...state, schedule: { ...state.schedule, ...action.patch } };
    case 'toggleWeekday': {
      if (!Number.isInteger(action.day) || action.day < 1 || action.day > 7) return state;
      const has = state.schedule.weekdays.includes(action.day);
      const weekdays = has
        ? state.schedule.weekdays.filter((d) => d !== action.day)
        : [...state.schedule.weekdays, action.day].sort((a, b) => a - b);
      return { ...state, schedule: { ...state.schedule, weekdays } };
    }
    case 'setSeats':
      return { ...state, seats: action.seats };
    case 'setToll':
      return { ...state, tollCents: action.cents };
    case 'routeLoading':
      return routeKey(state.departure, state.destination) === action.key
        ? { ...state, route: { status: 'loading', key: action.key } }
        : state;
    case 'routeResolved':
      return routeKey(state.departure, state.destination) === action.key
        ? { ...state, route: { status: 'ready', key: action.key, km: action.km, source: action.source } }
        : state;
    case 'routeFailed':
      return routeKey(state.departure, state.destination) === action.key
        ? { ...state, route: { status: 'error', key: action.key } }
        : state;
    case 'retryRoute':
      return { ...state, route: { status: 'idle' }, routeAttempt: state.routeAttempt + 1 };
    case 'next':
      if (state.step >= LAST_STEP || validateStep(state, state.step, action.now)) return state;
      return { ...state, step: state.step + 1 };
    case 'back':
      return state.step > 0 ? { ...state, step: state.step - 1 } : state;
    case 'goTo':
      // Retour uniquement vers une étape déjà franchie.
      return action.step >= 0 && action.step < state.step ? { ...state, step: action.step } : state;
    default:
      return state;
  }
}

/** Configuration admin utile au résumé (alias explicite). */
export type OfferSettings = Pick<AppSettings, 'mjsAddress'> & SnapshotSettingsInput;

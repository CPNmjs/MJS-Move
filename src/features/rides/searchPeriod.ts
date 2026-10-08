/**
 * Période de recherche de trajets (§10) — logique pure, testée (searchPeriod.test.ts).
 * Toutes les bornes sont calculées dans le calendrier de Paris (Europe/Paris).
 */
import { parisLocalToDate, toDayKey } from '@/domain/recurrence';

export type SearchPeriod = 'today' | 'tomorrow' | 'week' | 'date';

export const SEARCH_PERIODS: readonly SearchPeriod[] = ['today', 'tomorrow', 'week', 'date'];
export const DEFAULT_SEARCH_PERIOD: SearchPeriod = 'week';
/** Nombre de jours couverts par « 7 jours » (aujourd'hui inclus). */
export const WEEK_DAYS = 7;

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `'YYYY-MM-DD'` calendaire valide (ex. refuse 2026-02-30). */
export function isValidDayKey(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = DAY_KEY_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Ajoute `days` jours calendaires à une clé de jour `'YYYY-MM-DD'`. */
export function addDaysToDayKey(dayKey: string, days: number): string {
  const m = DAY_KEY_RE.exec(dayKey);
  if (!m) throw new RangeError(`Clé de jour invalide : ${dayKey}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Début (00:00, heure de Paris) du jour. */
export function startOfParisDay(dayKey: string): Date {
  return parisLocalToDate(dayKey, '00:00');
}

/** Fin (dernière milliseconde, heure de Paris) du jour. */
export function endOfParisDay(dayKey: string): Date {
  return new Date(startOfParisDay(addDaysToDayKey(dayKey, 1)).getTime() - 1);
}

/** Lit une période depuis l'URL (valeur inconnue → période par défaut). */
export function parsePeriod(value: string | null): SearchPeriod {
  return SEARCH_PERIODS.includes(value as SearchPeriod) ? (value as SearchPeriod) : DEFAULT_SEARCH_PERIOD;
}

export interface SearchRange {
  fromDate: Date;
  toDate: Date;
}

/**
 * Bornes de recherche pour une période. On ne cherche jamais dans le passé : `fromDate ≥ now`.
 * @returns null si la date précise est absente, invalide ou déjà passée.
 */
export function periodRange(period: SearchPeriod, dateKey: string | null, now: Date = new Date()): SearchRange | null {
  const today = toDayKey(now);
  const clampFrom = (d: Date): Date => (d.getTime() < now.getTime() ? now : d);
  switch (period) {
    case 'today':
      return { fromDate: now, toDate: endOfParisDay(today) };
    case 'tomorrow': {
      const tomorrow = addDaysToDayKey(today, 1);
      return { fromDate: startOfParisDay(tomorrow), toDate: endOfParisDay(tomorrow) };
    }
    case 'week':
      return { fromDate: now, toDate: endOfParisDay(addDaysToDayKey(today, WEEK_DAYS - 1)) };
    case 'date': {
      if (!isValidDayKey(dateKey) || dateKey < today) return null;
      return { fromDate: clampFrom(startOfParisDay(dateKey)), toDate: endOfParisDay(dateKey) };
    }
  }
}

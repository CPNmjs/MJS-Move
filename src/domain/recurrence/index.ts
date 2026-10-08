/**
 * Trajets récurrents : dépliage en occurrences datées (heure locale Europe/Paris).
 */
import { getParisParts, parisWallTimeToDate, parseTime } from './timezone';

export { APP_TIME_ZONE, getParisParts, parisLocalToDate, parseTime, toDayKey } from './timezone';

/** Nombre maximal d'occurrences générées par un trajet récurrent. */
export const MAX_OCCURRENCES = 60;

/** Garde-fou : nombre maximal de jours parcourus (~2 ans). */
const MAX_SCANNED_DAYS = 731;

export interface RecurrenceInput {
  /** Premier jour (seule la date calendaire de Paris est prise en compte). */
  startDate: Date;
  /** Dernier jour inclus (date calendaire de Paris). */
  endDate: Date;
  /** Jours ISO : 1 = lundi … 7 = dimanche. */
  weekdays: number[];
  /** Heure de départ 'HH:mm', heure locale de Paris. */
  time: string;
}

/**
 * Déplie une récurrence en instants de départ, triés chronologiquement.
 *
 * - Parcourt chaque jour (calendrier de Paris) de `startDate` à `endDate` inclus.
 * - Garde les jours dont le jour ISO est dans `weekdays`, à l'heure `time` (heure de Paris,
 *   changements d'heure gérés).
 * - Ignore les occurrences strictement antérieures à `now`.
 * - Au plus {@link MAX_OCCURRENCES} occurrences.
 *
 * @returns [] si `time` est invalide, si `weekdays` est vide ou si `endDate` < `startDate`.
 */
export function expandRecurrence(input: RecurrenceInput, now: Date = new Date()): Date[] {
  const t = parseTime(input.time);
  const weekdays = new Set(input.weekdays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7));
  if (!t || weekdays.size === 0) return [];
  if (Number.isNaN(input.startDate.getTime()) || Number.isNaN(input.endDate.getTime())) return [];

  const s = getParisParts(input.startDate);
  const e = getParisParts(input.endDate);
  // Compteurs calendaires en UTC "neutre" (pas d'heure) pour itérer jour par jour.
  const startDay = Date.UTC(s.year, s.month - 1, s.day);
  const endDay = Date.UTC(e.year, e.month - 1, e.day);
  const nowMs = now.getTime();

  const result: Date[] = [];
  for (let i = 0; i < MAX_SCANNED_DAYS && result.length < MAX_OCCURRENCES; i++) {
    const day = new Date(startDay + i * 86_400_000);
    if (day.getTime() > endDay) break;
    const jsDay = day.getUTCDay(); // 0 = dimanche
    const isoDay = jsDay === 0 ? 7 : jsDay;
    if (!weekdays.has(isoDay)) continue;
    const occurrence = parisWallTimeToDate(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      t.hour,
      t.minute,
    );
    if (occurrence.getTime() < nowMs) continue;
    result.push(occurrence);
  }
  return result;
}

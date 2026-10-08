/**
 * Conversions date ↔ heure locale Europe/Zurich (site MJS de Plan-les-Ouates) sans dépendance
 * externe (Intl uniquement). Europe/Zurich et Europe/Paris suivent les mêmes règles (CET/CEST,
 * mêmes dates de changement d'heure) : les fonctions `paris*` historiques gardent leur nom.
 */
export const APP_TIME_ZONE = 'Europe/Zurich';

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export interface ZonedParts {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Composantes calendaires de `date` en heure de Paris. */
export function getParisParts(date: Date): ZonedParts {
  const out: Record<string, number> = {};
  for (const p of partsFormatter.formatToParts(date)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year ?? 0,
    month: out.month ?? 1,
    day: out.day ?? 1,
    hour: (out.hour ?? 0) % 24,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
  };
}

/** Décalage (ms) de Paris par rapport à UTC à l'instant `epochMs`. */
function parisOffsetMs(epochMs: number): number {
  const p = getParisParts(new Date(epochMs));
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * Instant correspondant à une heure murale de Paris. En cas d'heure inexistante (passage à
 * l'heure d'été, ex. 02:30), l'instant renvoyé est décalé d'une heure ; en cas d'heure ambiguë
 * (passage à l'heure d'hiver), la première occurrence (heure d'été) est retenue.
 */
export function parisWallTimeToDate(year: number, month: number, day: number, hour: number, minute: number): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute, 0);
  const DAY = 86_400_000;
  // Offsets possibles autour de ce jour (un seul hors changement d'heure).
  const before = parisOffsetMs(wall - DAY);
  const after = parisOffsetMs(wall + DAY);
  const matches = (epoch: number): boolean => {
    const p = getParisParts(new Date(epoch));
    return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute;
  };
  const valid = [wall - before, wall - after].filter(matches).sort((a, b) => a - b);
  const first = valid[0];
  // Heure inexistante : on applique l'offset d'avant le changement (→ décalage d'une heure).
  return new Date(first ?? wall - before);
}

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Parse 'HH:mm' (00:00..23:59). null si invalide. */
export function parseTime(time: string): { hour: number; minute: number } | null {
  const m = TIME_RE.exec(time);
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** Clé de jour 'YYYY-MM-DD' en heure de Paris. */
export function toDayKey(d: Date): string {
  const p = getParisParts(d);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Instant correspondant au jour `dayKey` ('YYYY-MM-DD') à l'heure `time` ('HH:mm'), heure de Paris.
 * @throws RangeError si le format est invalide.
 */
export function parisLocalToDate(dayKey: string, time: string): Date {
  const d = DAY_KEY_RE.exec(dayKey);
  const t = parseTime(time);
  if (!d || !t) throw new RangeError(`Date/heure invalide : ${dayKey} ${time}`);
  return parisWallTimeToDate(Number(d[1]), Number(d[2]), Number(d[3]), t.hour, t.minute);
}

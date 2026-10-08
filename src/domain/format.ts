/**
 * Formatage d'affichage : montants en francs suisses (formatage manuel déterministe,
 * indépendant d'ICU), dates en français (Intl `fr-FR`), fuseau Europe/Zurich
 * (site MJS de Plan-les-Ouates).
 */
const LOCALE = 'fr-FR';
const TIME_ZONE = 'Europe/Zurich';

const dateFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const longDateFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const dayLabelFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** Séparateur des milliers suisse : apostrophe typographique (U+2019). */
const THOUSANDS_SEP = '’';
/** Espace insécable (U+00A0) entre le montant et « CHF ». */
const NBSP = ' ';

/** Groupe un entier positif (chaîne de chiffres) par milliers : "1234567" → "1’234’567". */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEP);
}

/**
 * Formate un entier signé exprimé en unités de 10^-decimals (ex. centimes) en
 * nombre suisse : "-1’234.56". Indépendant d'ICU. Pas de « -0.00 ».
 */
function formatScaled(scaled: number, decimals: number): string {
  const negative = scaled < 0;
  const abs = String(Math.abs(scaled)).padStart(decimals + 1, '0');
  const intPart = abs.slice(0, abs.length - decimals);
  const fracPart = abs.slice(abs.length - decimals);
  return `${negative ? '-' : ''}${groupThousands(intPart)}.${fracPart}`;
}

/**
 * Montant en centimes → "4.16 CHF". Formatage suisse manuel, déterministe (sans Intl/ICU) :
 * point décimal, apostrophe typographique U+2019 des milliers « 1’234.56 CHF »,
 * espace insécable U+00A0 avant « CHF », signe moins ASCII en tête (« -2.50 CHF »).
 * Arrondi au centime. Valeur non finie → "0.00 CHF".
 */
export function formatMoney(cents: number): string {
  const scaled = Number.isFinite(cents) ? Math.round(cents) : 0;
  return `${formatScaled(scaled === 0 ? 0 : scaled, 2)}${NBSP}CHF`;
}

/**
 * Prix du carburant (centimes par litre) → "2.00 CHF/L" (même rendu que `formatMoney`,
 * jusqu'à 3 décimales : 185.5 → "1.855 CHF/L"). Valeur non finie → "0.00 CHF/L".
 */
export function formatFuelPrice(centsPerLiter: number): string {
  const millis = Number.isFinite(centsPerLiter) ? Math.round(centsPerLiter * 10) : 0;
  const safe = millis === 0 ? 0 : millis;
  const text = safe % 10 === 0 ? formatScaled(safe / 10, 2) : formatScaled(safe, 3);
  return `${text}${NBSP}CHF/L`;
}

/**
 * Accord singulier/pluriel français : |n| ≤ 1 → singulier (« 0 passager », « 1 place »,
 * « 1,5 km »), sinon pluriel. Renvoie uniquement le mot (pas le nombre).
 * @example `${n} ${plural(n, 'passager', 'passagers')}`
 */
export function plural(n: number, singular: string, pluralForm: string): string {
  return Math.abs(n) < 2 ? singular : pluralForm;
}

/** "7 oct. 2026" ; avec `{ long: true }` : "mercredi 7 octobre 2026". */
export function formatDate(d: Date, options: { long?: boolean } = {}): string {
  return (options.long ? longDateFormatter : dateFormatter).format(d);
}

/** "08:30" (24 h, heure de Genève/Zurich). */
export function formatTime(d: Date): string {
  return timeFormatter.format(d);
}

/** "7 oct. 2026 à 08:30". */
export function formatDateTime(d: Date): string {
  return `${formatDate(d)} à ${formatTime(d)}`;
}

/** Libellé court de jour : "Mer. 7 oct." (heure de Genève/Zurich). */
export function formatDayLabel(d: Date): string {
  const parts = dayLabelFormatter.formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = get('weekday');
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalized} ${get('day')} ${get('month')}`;
}

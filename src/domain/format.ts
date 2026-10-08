/**
 * Formatage d'affichage : montants en francs suisses (Intl `fr-CH`, devise CHF),
 * dates en français (Intl `fr-FR`), fuseau Europe/Zurich (site MJS de Plan-les-Ouates).
 */
const LOCALE = 'fr-FR';
const MONEY_LOCALE = 'fr-CH';
const TIME_ZONE = 'Europe/Zurich';

const moneyFormatter = new Intl.NumberFormat(MONEY_LOCALE, { style: 'currency', currency: 'CHF' });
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

/**
 * Montant en centimes → "4.16 CHF" (rendu Intl fr-CH tel quel : point décimal,
 * apostrophe des milliers « 1'234.56 CHF », espace insécable avant « CHF »).
 * Valeur non finie → "0.00 CHF".
 */
export function formatMoney(cents: number): string {
  const value = Number.isFinite(cents) ? Math.round(cents) / 100 : 0;
  return moneyFormatter.format(value === 0 ? 0 : value);
}

const fuelPriceFormatter = new Intl.NumberFormat(MONEY_LOCALE, {
  style: 'currency',
  currency: 'CHF',
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});

/**
 * Prix du carburant (centimes par litre) → "2.00 CHF/L" (même rendu que `formatMoney`,
 * jusqu'à 3 décimales : 185.5 → "1.855 CHF/L"). Valeur non finie → "0.00 CHF/L".
 */
export function formatFuelPrice(centsPerLiter: number): string {
  const value = Number.isFinite(centsPerLiter) ? centsPerLiter / 100 : 0;
  return `${fuelPriceFormatter.format(value === 0 ? 0 : value)}/L`;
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

/**
 * Formatage d'affichage (locale fr-FR, fuseau Europe/Paris).
 */
const LOCALE = 'fr-FR';
const TIME_ZONE = 'Europe/Paris';

const moneyFormatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'EUR' });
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
 * Montant en centimes → "4,16 €" (séparateurs insécables Intl fr-FR).
 * Valeur non finie → "0,00 €".
 */
export function formatMoney(cents: number): string {
  const value = Number.isFinite(cents) ? Math.round(cents) / 100 : 0;
  return moneyFormatter.format(value === 0 ? 0 : value);
}

/** "7 oct. 2026" ; avec `{ long: true }` : "mercredi 7 octobre 2026". */
export function formatDate(d: Date, options: { long?: boolean } = {}): string {
  return (options.long ? longDateFormatter : dateFormatter).format(d);
}

/** "08:30" (24 h, heure de Paris). */
export function formatTime(d: Date): string {
  return timeFormatter.format(d);
}

/** "7 oct. 2026 à 08:30". */
export function formatDateTime(d: Date): string {
  return `${formatDate(d)} à ${formatTime(d)}`;
}

/** Libellé court de jour : "Mer. 7 oct." (heure de Paris). */
export function formatDayLabel(d: Date): string {
  const parts = dayLabelFormatter.formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = get('weekday');
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalized} ${get('day')} ${get('month')}`;
}

/**
 * Messagerie trajet — logique pure (testée) : validation de saisie, groupement par jour,
 * heure relative, liens de carte, fusion messages temps réel / anciens / envois optimistes.
 */
import { formatDate, formatDayLabel, formatTime } from '@/domain/format';
import { parisLocalToDate, parseTime, toDayKey } from '@/domain/recurrence';
import type { ChatMessage, Conversation, GeoPoint } from '@/domain/types';
import { addDaysToDayKey } from '@/features/rides/searchPeriod';

/** Longueur max d'un message texte (contrat ChatMessage). */
export const MAX_MESSAGE_LENGTH = 1000;
/** Longueur max de la note d'un point de rendez-vous. */
export const MAX_NOTE_LENGTH = 300;
/** Taille d'une page de `loadOlderMessages`. */
export const OLDER_PAGE_SIZE = 50;
/** Nombre de messages renvoyés par `watchMessages`. */
export const LIVE_WINDOW = 100;

// ---------------------------------------------------------------------------
// Saisie
// ---------------------------------------------------------------------------

export interface TextValidation {
  /** Texte à envoyer (espaces de début/fin retirés). */
  value: string;
  /** Envoi possible. */
  ok: boolean;
  /** Caractères restants (négatif si dépassement). */
  remaining: number;
  /** Message d'erreur lisible (dépassement uniquement ; un champ vide n'est pas une erreur). */
  error: string | null;
}

/** Valide un texte saisi (message : 1..1000 ; note : 0..300 avec `allowEmpty`). */
export function validateText(raw: string, max: number = MAX_MESSAGE_LENGTH, allowEmpty = false): TextValidation {
  const value = raw.trim();
  const remaining = max - value.length;
  if (remaining < 0) {
    const over = -remaining;
    return { value, ok: false, remaining, error: `${over} caractère${over > 1 ? 's' : ''} en trop (maximum ${max}).` };
  }
  return { value, ok: allowEmpty || value.length > 0, remaining, error: null };
}

/** Entrée envoie, Maj+Entrée (ou composition IME en cours) insère une nouvelle ligne. */
export function isSendShortcut(e: { key: string; shiftKey: boolean; isComposing?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.isComposing;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** Libellé d'un séparateur de jour : « Aujourd’hui », « Hier », « Lun. 7 oct. » (+ année si différente). */
export function dayLabel(d: Date, now: Date = new Date()): string {
  const key = toDayKey(d);
  const today = toDayKey(now);
  if (key === today) return 'Aujourd’hui';
  if (key === addDaysToDayKey(today, -1)) return 'Hier';
  if (key.slice(0, 4) !== today.slice(0, 4)) return formatDate(d);
  return formatDayLabel(d);
}

/**
 * Heure relative compacte pour la boîte de réception :
 * « À l’instant » (< 1 min), « 5 min » (< 1 h), « 14:32 » (aujourd’hui), « Hier », « Lun. 7 oct. », « 7 oct. 2025 ».
 */
export function formatRelativeTime(d: Date, now: Date = new Date()): string {
  const diff = now.getTime() - d.getTime();
  if (diff < 60_000 && diff > -60_000) return 'À l’instant';
  if (diff > 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} min`;
  const key = toDayKey(d);
  const today = toDayKey(now);
  if (key === today) return formatTime(d);
  if (key === addDaysToDayKey(today, -1)) return 'Hier';
  if (key.slice(0, 4) !== today.slice(0, 4)) return formatDate(d);
  return formatDayLabel(d);
}

/** Termine une phrase par un point sans le doubler (« Mar. 13 oct. » + « . » → « Mar. 13 oct. »). */
export function endSentence(s: string): string {
  const t = s.trimEnd();
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}

/**
 * Message d'erreur de chargement de la messagerie : conseil réseau seulement pour une erreur NETWORK
 * (index en construction, accès refusé… → message neutre).
 */
export function chatLoadErrorMessage(e: unknown, what: string): string {
  const code = typeof e === 'object' && e !== null && 'code' in e ? (e as { code: unknown }).code : null;
  if (code === 'NETWORK') return `Impossible de charger ${what}. Vérifiez votre connexion puis réessayez.`;
  return `Messagerie momentanément indisponible : impossible de charger ${what} pour le moment. Réessayez dans quelques instants.`;
}

/** Heure "HH:mm" (Europe/Zurich) d'une date — pré-remplissage de l'heure du point de RDV. */
export function timeOf(d: Date): string {
  return formatTime(d);
}

/**
 * Date du point de RDV : le jour du trajet à l'heure saisie (Europe/Zurich).
 * Heure vide → null (facultative) ; heure invalide → undefined (à signaler).
 */
export function meetingDate(rideDepartureAt: Date, time: string): Date | null | undefined {
  const t = time.trim();
  if (!t) return null;
  if (!parseTime(t)) return undefined;
  return parisLocalToDate(toDayKey(rideDepartureAt), t);
}

// ---------------------------------------------------------------------------
// Groupement / fusion
// ---------------------------------------------------------------------------

/** Message affiché : réel (`ChatMessage`) ou envoi optimiste en cours / échoué. */
export interface DisplayMessage extends ChatMessage {
  /** Statut local d'un envoi optimiste (absent pour un message confirmé). */
  local?: 'sending' | 'failed';
}

export interface PendingMessage {
  tempId: string;
  text: string;
  createdAt: Date;
  status: 'sending' | 'failed';
}

export interface DayGroup {
  key: string;
  label: string;
  messages: DisplayMessage[];
}

/** Regroupe des messages (déjà triés) par jour Europe/Zurich. */
export function groupByDay(messages: DisplayMessage[], now: Date = new Date()): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const m of messages) {
    const key = toDayKey(m.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.messages.push(m);
    else groups.push({ key, label: dayLabel(m.createdAt, now), messages: [m] });
  }
  return groups;
}

/**
 * Fusionne messages anciens (pagination) + fenêtre temps réel + envois optimistes :
 * dédoublonnage par id, tri chronologique, et un envoi optimiste disparaît dès que le
 * message réel correspondant (même auteur, même texte, créé après lui ± 1 min) est arrivé.
 */
export function mergeMessages(older: ChatMessage[], live: ChatMessage[], pending: PendingMessage[], myId: string): DisplayMessage[] {
  const byId = new Map<string, DisplayMessage>();
  for (const m of older) byId.set(m.id, m);
  for (const m of live) byId.set(m.id, m);
  const real = [...byId.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const used = new Set<string>();
  const out: DisplayMessage[] = [...real];
  for (const p of pending) {
    const match = real.find(
      (m) =>
        !used.has(m.id) &&
        m.senderId === myId &&
        m.kind === 'TEXT' &&
        m.text === p.text &&
        m.createdAt.getTime() >= p.createdAt.getTime() - 60_000,
    );
    if (match) {
      used.add(match.id);
      continue;
    }
    out.push({ id: p.tempId, senderId: myId, kind: 'TEXT', text: p.text, meetingPoint: null, refMessageId: null, createdAt: p.createdAt, local: p.status });
  }
  return out;
}

/** Le défilement est-il (presque) tout en bas ? */
export function isNearBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }, threshold = 80): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

// ---------------------------------------------------------------------------
// Conversation
// ---------------------------------------------------------------------------

export interface Interlocutor {
  name: string;
  /** Rôle de l'interlocuteur sur le trajet. */
  role: 'driver' | 'passenger';
  roleLabel: 'Conducteur' | 'Passager';
}

/** L'autre participant de la conversation, vu par `myId`. */
export function interlocutorOf(c: Conversation, myId: string): Interlocutor {
  return c.driverId === myId
    ? { name: c.passengerName, role: 'passenger', roleLabel: 'Passager' }
    : { name: c.driverName, role: 'driver', roleLabel: 'Conducteur' };
}

/** Fiche du trajet : `/my-rides/:id` pour le conducteur, `/rides/:id` pour le passager. */
export function rideLinkOf(c: Conversation, myId: string): string {
  return c.driverId === myId ? `/my-rides/${c.rideId}` : `/rides/${c.rideId}`;
}

/** Aperçu du dernier message pour la boîte de réception (« Vous : … » si j'en suis l'auteur). */
export function previewOf(c: Conversation, myId: string): string {
  if (!c.lastMessageText) return 'Aucun message pour l’instant';
  const text = c.lastMessageText.replace(/\s+/g, ' ').trim();
  return c.lastSenderId === myId ? `Vous : ${text}` : text;
}

/** « Saint-Julien → MJS · Lun. 7 oct. à 07:45 ». */
export function rideSummary(c: Pick<Conversation, 'rideLabel' | 'rideDepartureAt'>, now: Date = new Date()): string {
  const day = dayLabel(c.rideDepartureAt, now);
  return `${c.rideLabel} · ${day} à ${formatTime(c.rideDepartureAt)}`;
}

// ---------------------------------------------------------------------------
// Point de rendez-vous
// ---------------------------------------------------------------------------

export interface MapLinks {
  /** OpenStreetMap (web, toutes plateformes). */
  osm: string;
  /** Google Maps (web / app). */
  google: string;
  /** Plans d'Apple (iOS / macOS). */
  apple: string;
  /** URI `geo:` (Android ouvre l'app de navigation installée). */
  geo: string;
}

function coord(n: number): string {
  return (Math.round(n * 1e6) / 1e6).toString();
}

/** Liens vers les applications de carte pour un point (coordonnées à 6 décimales). */
export function buildMapLinks(p: GeoPoint, label = ''): MapLinks {
  const lat = coord(p.lat);
  const lng = coord(p.lng);
  const q = encodeURIComponent(label.trim());
  return {
    osm: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`,
    google: `https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}`,
    apple: `https://maps.apple.com/?ll=${lat},${lng}&q=${q || `${lat},${lng}`}`,
    geo: `geo:${lat},${lng}?q=${lat},${lng}${q ? `(${q})` : ''}`,
  };
}

/** Plateforme pour choisir le lien « natif » (Plans sur Apple, geo: sur Android). */
export function mapPlatform(userAgent: string): 'apple' | 'android' | 'other' {
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ipod|macintosh/i.test(userAgent)) return 'apple';
  return 'other';
}

/** Texte copié par « Copier l'adresse ». */
export function meetingPointClipboardText(mp: { label: string; location: GeoPoint }): string {
  return `${mp.label} (${coord(mp.location.lat)}, ${coord(mp.location.lng)})`;
}

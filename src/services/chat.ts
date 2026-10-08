/**
 * Messagerie trajet (passager ↔ conducteur) — points de rendez-vous précis.
 *
 * Modèle : `conversations/{rideId}_{passengerId}` + sous-collection `messages/{auto}` (immuable).
 * Accès : uniquement les 2 participants, compte actif (aucun accès ADMIN), cf. firestore.rules.
 *
 * Comportements à connaître (UI) :
 * - À la création, `lastMessageAt = createdAt` (serverTimestamp) et `lastMessageText = lastSenderId = null` :
 *   une conversation sans message reste visible dans la boîte de réception (requête triée par lastMessageAt,
 *   un champ null en serait exclu). `isUnread` renvoie false tant que `lastSenderId` est null.
 * - Envoi = batch atomique : message + mise à jour de la conversation (aperçu ≤ 120 car., lastMessageAt,
 *   lastSenderId, lastReadAt[expéditeur]). Les rules exigent ce couplage (champ technique `lastMessageId`,
 *   non exposé dans le type `Conversation`).
 * - Les snapshots temps réel utilisent `serverTimestamps: 'estimate'` : un message en attente d'écriture
 *   apparaît immédiatement (affichage optimiste) avec une date estimée locale.
 * - La promesse de `sendText`/`sendMeetingPoint` ne se résout qu'à la confirmation serveur (hors ligne :
 *   en attente jusqu'au retour du réseau) — ne pas bloquer la saisie dessus.
 * - Négociation du point de RDV : chaque carte MEETING_POINT devient `pendingMeetingPoint` (remplace la
 *   précédente) ; seul l'AUTRE participant peut l'accepter (`acceptMeetingPoint`, transaction) → message
 *   MEETING_POINT_ACCEPTED + `agreedMeetingPoint` (copie figée, vérifiée par les rules contre la carte).
 */
import {
  collection,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
  type SnapshotOptions,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { coefficientFromPickup } from '../domain/pricing';
import { AppError, type ChatService } from './contracts';
import {
  bookingIdFor,
  COL,
  docRef,
  getCurrentUser,
  guard,
  requireUid,
  shortName,
  toAppError,
  toDate,
  toDateOrNull,
  toGeoPoint,
  toRide,
} from './internal';
import { rideLabel } from './rides';
import type { AgreedMeetingPoint, ChatMessage, Conversation, GeoPoint, MeetingPointDetails, MessageKind } from '../domain/types';

export const CONVERSATIONS = 'conversations';
export const MESSAGES = 'messages';
export const INBOX_LIMIT = 30;
export const MESSAGES_LIMIT = 100;
export const OLDER_MESSAGES_LIMIT = 50;
export const TEXT_MAX = 1000;
export const NOTE_MAX = 300;
export const MEETING_LABEL_MAX = 200;
export const PREVIEW_MAX = 120;
export const MEETING_POINT_PREVIEW = '📍 Point de rendez-vous';
export const NOT_PENDING = "Cette proposition n'est plus en attente.";
export const OWN_PROPOSAL = 'Vous ne pouvez pas accepter votre propre proposition.';

const SNAP_OPTS: SnapshotOptions = { serverTimestamps: 'estimate' };

const convRef = (id: string) => doc(db, CONVERSATIONS, id);
const messagesRef = (id: string) => collection(db, CONVERSATIONS, id, MESSAGES);

// ---------------------------------------------------------------------------
// Logique pure (testée)
// ---------------------------------------------------------------------------

/** Espaces normalisés, ≤ 120 unités UTF-16 (sans couper un caractère hors BMP, ex. emoji). */
function truncatePreview(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= PREVIEW_MAX) return flat;
  let out = '';
  for (const ch of flat) {
    if (out.length + ch.length > PREVIEW_MAX - 1) break;
    out += ch;
  }
  return `${out.trimEnd()}…`;
}

/** Aperçu d'un message pour la boîte de réception : espaces normalisés, ≤ 120 caractères. */
export function messagePreview(kind: MessageKind, text: string): string {
  if (kind === 'MEETING_POINT') return MEETING_POINT_PREVIEW;
  return truncatePreview(text);
}

/** Aperçu d'une étape de négociation du point de RDV (≤ 120 caractères). */
export function meetingPointPreview(step: 'PROPOSED' | 'COUNTER' | 'ACCEPTED', label: string): string {
  const prefix =
    step === 'ACCEPTED' ? '✅ Point de RDV convenu' : step === 'COUNTER' ? '📍 Contre-proposition' : '📍 Point de RDV proposé';
  return truncatePreview(`${prefix} : ${label}`);
}

/** Texte d'un message TEXT : trim, 1..1000 caractères. */
export function normalizeText(text: string): string {
  const t = text.trim();
  if (t.length === 0) throw new AppError('NOT_ALLOWED', 'Le message est vide.');
  if (t.length > TEXT_MAX) throw new AppError('NOT_ALLOWED', `Message trop long (${TEXT_MAX} caractères maximum).`);
  return t;
}

/** Point de rendez-vous validé (coordonnées NON arrondies : visibles des 2 participants seulement). */
export function normalizeMeetingPoint(
  point: { label: string; location: GeoPoint; at: Date | null },
  note = '',
): { label: string; location: GeoPoint; at: Date | null; note: string } {
  const label = (point.label ?? '').trim();
  if (label.length === 0) throw new AppError('INVALID_ADDRESS', 'Indiquez le lieu du rendez-vous.');
  if (label.length > MEETING_LABEL_MAX) {
    throw new AppError('INVALID_ADDRESS', `Libellé du lieu trop long (${MEETING_LABEL_MAX} caractères maximum).`);
  }
  const { lat, lng } = point.location ?? { lat: NaN, lng: NaN };
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new AppError('INVALID_ADDRESS', 'Position du rendez-vous invalide.');
  }
  const at = point.at ?? null;
  if (at !== null && Number.isNaN(at.getTime())) throw new AppError('NOT_ALLOWED', 'Heure du rendez-vous invalide.');
  const n = note.trim();
  if (n.length > NOTE_MAX) throw new AppError('NOT_ALLOWED', `Note trop longue (${NOTE_MAX} caractères maximum).`);
  return { label, location: { lat, lng }, at, note: n };
}

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

type Snap = DocumentSnapshot<DocumentData> | QueryDocumentSnapshot<DocumentData>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function toConversation(snap: Snap): Conversation {
  const d = snap.data(SNAP_OPTS) ?? {};
  const driverId = str(d.driverId);
  const passengerId = str(d.passengerId);
  const lastReadAt: Record<string, Date | null> = {};
  const rawRead = d.lastReadAt !== null && typeof d.lastReadAt === 'object' ? (d.lastReadAt as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(rawRead)) lastReadAt[k] = toDateOrNull(v);
  return {
    id: snap.id,
    rideId: str(d.rideId),
    driverId,
    passengerId,
    participantIds: [driverId, passengerId],
    driverName: str(d.driverName),
    passengerName: str(d.passengerName),
    rideLabel: str(d.rideLabel),
    rideDepartureAt: toDate(d.rideDepartureAt),
    lastMessageText: strOrNull(d.lastMessageText),
    lastMessageAt: toDateOrNull(d.lastMessageAt),
    lastSenderId: strOrNull(d.lastSenderId),
    lastReadAt,
    pendingMeetingPoint: toPendingMeetingPoint(d.pendingMeetingPoint),
    agreedMeetingPoint: toAgreedMeetingPoint(d.agreedMeetingPoint),
    createdAt: toDate(d.createdAt),
  };
}

const rec = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : null;

function toMeetingPointDetails(v: unknown): MeetingPointDetails | null {
  const mp = rec(v);
  return mp ? { label: str(mp.label), location: toGeoPoint(mp.location), at: toDateOrNull(mp.at) } : null;
}

/** Absent (anciens docs) / invalide → null. */
function toPendingMeetingPoint(v: unknown): Conversation['pendingMeetingPoint'] {
  const p = rec(v);
  return p && typeof p.messageId === 'string' ? { messageId: p.messageId, proposedBy: str(p.proposedBy) } : null;
}

/** Absent (anciens docs) / invalide → null. */
function toAgreedMeetingPoint(v: unknown): AgreedMeetingPoint | null {
  const a = rec(v);
  const details = toMeetingPointDetails(a);
  if (!a || !details || typeof a.messageId !== 'string') return null;
  return {
    ...details,
    messageId: a.messageId,
    proposedBy: str(a.proposedBy),
    acceptedBy: str(a.acceptedBy),
    agreedAt: toDate(a.agreedAt),
  };
}

const KINDS: readonly MessageKind[] = ['TEXT', 'MEETING_POINT', 'MEETING_POINT_ACCEPTED'];

export function toChatMessage(snap: Snap): ChatMessage {
  const d = snap.data(SNAP_OPTS) ?? {};
  const kind: MessageKind = KINDS.includes(d.kind as MessageKind) ? (d.kind as MessageKind) : 'TEXT';
  return {
    id: snap.id,
    senderId: str(d.senderId),
    kind,
    text: str(d.text),
    meetingPoint: kind === 'TEXT' ? null : toMeetingPointDetails(d.meetingPoint),
    refMessageId: strOrNull(d.refMessageId),
    createdAt: toDate(d.createdAt),
  };
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------

/**
 * Message + mise à jour de la conversation (aperçu, lastMessage*, lastReadAt[moi]) dans un même batch.
 * MEETING_POINT : la conversation pointe la nouvelle carte comme proposition en attente (remplace la précédente).
 */
async function send(
  conversationId: string,
  kind: 'TEXT' | 'MEETING_POINT',
  text: string,
  meetingPoint: MeetingPointDetails | null,
  refMessageId: string | null = null,
): Promise<void> {
  const uid = requireUid();
  await guard(async () => {
    const cRef = convRef(conversationId);
    const mRef = doc(messagesRef(conversationId)); // id généré côté client : référencé dans le même batch
    const batch = writeBatch(db);
    batch.set(mRef, {
      senderId: uid,
      kind,
      text,
      meetingPoint: meetingPoint
        ? {
            label: meetingPoint.label,
            location: { lat: meetingPoint.location.lat, lng: meetingPoint.location.lng },
            at: meetingPoint.at ? Timestamp.fromDate(meetingPoint.at) : null,
          }
        : null,
      refMessageId,
      createdAt: serverTimestamp(),
    });
    const preview =
      kind === 'MEETING_POINT' && meetingPoint
        ? meetingPointPreview(refMessageId ? 'COUNTER' : 'PROPOSED', meetingPoint.label)
        : messagePreview(kind, text);
    const extra: unknown[] = kind === 'MEETING_POINT' ? ['pendingMeetingPoint', { messageId: mRef.id, proposedBy: uid }] : [];
    batch.update(
      cRef,
      'lastMessageText',
      preview,
      'lastMessageAt',
      serverTimestamp(),
      'lastSenderId',
      uid,
      'lastMessageId',
      mRef.id,
      new FieldPath('lastReadAt', uid),
      serverTimestamp(),
      ...extra,
    );
    await batch.commit();
  });
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export const chatService: ChatService = {
  async openConversation(rideId, passengerId) {
    const uid = requireUid();
    return guard(async () => {
      const me = await getCurrentUser();
      if (!me.active) throw new AppError('NOT_ALLOWED', "Votre compte n'est pas encore validé.");
      const rideSnap = await getDoc(docRef(COL.rides, rideId));
      if (!rideSnap.exists()) throw new AppError('NOT_ALLOWED', 'Trajet introuvable.');
      const ride = toRide(rideSnap);

      const asDriver = passengerId !== undefined && passengerId !== uid;
      const pid = asDriver ? passengerId : uid;
      if (asDriver && ride.driverId !== uid) {
        throw new AppError('NOT_ALLOWED', 'Seul le conducteur du trajet peut contacter ses passagers.');
      }
      if (!asDriver && ride.driverId === uid) {
        throw new AppError('NOT_ALLOWED', 'Vous êtes le conducteur de ce trajet : ouvrez la conversation depuis la demande du passager.');
      }
      const conversationId = bookingIdFor(rideId, pid);
      const ref = convRef(conversationId);

      // Conversation existante : accessible quel que soit l'état du trajet.
      if ((await getDoc(ref)).exists()) return conversationId;

      let passengerFallback = '';
      if (asDriver) {
        const booking = await getDoc(docRef(COL.bookings, conversationId));
        if (!booking.exists()) {
          throw new AppError('NOT_ALLOWED', "Ce passager n'a pas demandé de place sur ce trajet.");
        }
        passengerFallback = str(booking.data().passengerName);
      } else if (ride.status !== 'OPEN') {
        throw new AppError('RIDE_NOT_OPEN', "Ce trajet n'est plus ouvert : impossible de démarrer une conversation.");
      }

      const [driverProfile, passengerProfile] = await Promise.all([
        getDoc(docRef(COL.publicProfiles, ride.driverId)),
        getDoc(docRef(COL.publicProfiles, pid)),
      ]);
      const nameOf = (s: Snap, fallback: string) => {
        const d = s.exists() ? s.data() : null;
        const name = d ? shortName(str(d.firstName), str(d.lastName)) : '';
        return (name || fallback || 'Utilisateur').slice(0, 80);
      };
      const driverName = nameOf(driverProfile, ride.driverName);
      const passengerName = nameOf(passengerProfile, asDriver ? passengerFallback : shortName(me.firstName, me.lastName));

      await runTransaction(db, async (tx) => {
        const current = await tx.get(ref);
        if (current.exists()) return; // créée entre-temps (autre onglet / autre participant) : idempotent
        tx.set(ref, {
          rideId,
          driverId: ride.driverId,
          passengerId: pid,
          participantIds: [ride.driverId, pid],
          driverName,
          passengerName,
          rideLabel: rideLabel(ride).slice(0, 300),
          rideDepartureAt: Timestamp.fromDate(ride.departureAt),
          lastMessageText: null,
          // Égal à createdAt : sinon la conversation serait exclue de la boîte de réception (orderBy).
          lastMessageAt: serverTimestamp(),
          lastSenderId: null,
          lastMessageId: null,
          lastReadAt: { [ride.driverId]: null, [pid]: null },
          pendingMeetingPoint: null,
          agreedMeetingPoint: null,
          createdAt: serverTimestamp(),
        });
      });
      return conversationId;
    });
  },

  async getConversation(conversationId) {
    requireUid();
    return guard(async () => {
      const snap = await getDoc(convRef(conversationId));
      return snap.exists() ? toConversation(snap) : null;
    });
  },

  watchMyConversations(cb, onError) {
    let uid: string;
    try {
      uid = requireUid();
    } catch (e) {
      onError?.(toAppError(e));
      return () => {};
    }
    const q = query(
      collection(db, CONVERSATIONS),
      where('participantIds', 'array-contains', uid),
      orderBy('lastMessageAt', 'desc'),
      limit(INBOX_LIMIT),
    );
    return onSnapshot(
      q,
      (snap) => cb(snap.docs.map(toConversation)),
      (err) => onError?.(toAppError(err)),
    );
  },

  watchMessages(conversationId, cb, onError) {
    try {
      requireUid();
    } catch (e) {
      onError?.(toAppError(e));
      return () => {};
    }
    const q = query(messagesRef(conversationId), orderBy('createdAt', 'desc'), limit(MESSAGES_LIMIT));
    return onSnapshot(
      q,
      (snap) => cb(snap.docs.map(toChatMessage).reverse()),
      (err) => onError?.(toAppError(err)),
    );
  },

  async loadOlderMessages(conversationId, before) {
    requireUid();
    return guard(async () => {
      const snap = await getDocs(
        query(
          messagesRef(conversationId),
          where('createdAt', '<', Timestamp.fromDate(before)),
          orderBy('createdAt', 'desc'),
          limit(OLDER_MESSAGES_LIMIT),
        ),
      );
      return snap.docs.map(toChatMessage).reverse();
    });
  },

  async sendText(conversationId, text) {
    const t = normalizeText(text);
    await send(conversationId, 'TEXT', t, null);
  },

  async sendMeetingPoint(conversationId, point, note, refMessageId) {
    const p = normalizeMeetingPoint(point, note);
    const ref = refMessageId && refMessageId.length > 0 ? refMessageId : null;
    await send(conversationId, 'MEETING_POINT', p.note, { label: p.label, location: p.location, at: p.at }, ref);
  },

  async acceptMeetingPoint(conversationId, messageId) {
    const uid = requireUid();
    await guard(async () => {
      const cRef = convRef(conversationId);
      const cardRef = doc(messagesRef(conversationId), messageId);
      const ackRef = doc(messagesRef(conversationId));
      await runTransaction(db, async (tx) => {
        const cSnap = await tx.get(cRef);
        if (!cSnap.exists()) throw new AppError('NOT_ALLOWED', NOT_PENDING);
        const pending = toPendingMeetingPoint(cSnap.data().pendingMeetingPoint);
        if (!pending || pending.messageId !== messageId) throw new AppError('NOT_ALLOWED', NOT_PENDING);
        if (pending.proposedBy === uid) throw new AppError('NOT_ALLOWED', OWN_PROPOSAL);
        const card = await tx.get(cardRef);
        const raw = card.exists() ? rec(card.data().meetingPoint) : null;
        const loc = raw ? rec(raw.location) : null;
        if (!card.exists() || card.data().kind !== 'MEETING_POINT' || !raw || !loc) {
          throw new AppError('NOT_ALLOWED', NOT_PENDING);
        }
        // Copie EXACTE des valeurs stockées (les rules comparent au message référencé).
        const copy = { label: raw.label, location: { lat: loc.lat, lng: loc.lng }, at: raw.at ?? null };

        // §20 : la réservation éventuelle (même id que la conversation) est recalculée depuis le point accepté,
        // si le trajet est OPEN et la réservation PENDING/CONFIRMED (vérifié par les rules dans ce même batch).
        const bookingRef = docRef(COL.bookings, conversationId);
        const bookingSnap = await tx.get(bookingRef);
        let coefficientUpdate: { coefficient: number; coefficientBasis: 'MEETING_POINT' } | null = null;
        const bStatus = bookingSnap.exists() ? bookingSnap.data().status : null;
        if ((bStatus === 'PENDING' || bStatus === 'CONFIRMED') && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
          const rideSnap = await tx.get(docRef(COL.rides, str(bookingSnap.data()?.rideId)));
          if (rideSnap.exists()) {
            const ride = toRide(rideSnap);
            if (ride.status === 'OPEN') {
              coefficientUpdate = {
                coefficient: coefficientFromPickup({ lat: loc.lat, lng: loc.lng }, ride),
                coefficientBasis: 'MEETING_POINT',
              };
            }
          }
        }
        tx.set(ackRef, {
          senderId: uid,
          kind: 'MEETING_POINT_ACCEPTED',
          text: '',
          meetingPoint: copy,
          refMessageId: messageId,
          createdAt: serverTimestamp(),
        });
        tx.update(
          cRef,
          'agreedMeetingPoint',
          { ...copy, messageId, proposedBy: pending.proposedBy, acceptedBy: uid, agreedAt: serverTimestamp() },
          'pendingMeetingPoint',
          null,
          'lastMessageText',
          meetingPointPreview('ACCEPTED', str(raw.label)),
          'lastMessageAt',
          serverTimestamp(),
          'lastSenderId',
          uid,
          'lastMessageId',
          ackRef.id,
          new FieldPath('lastReadAt', uid),
          serverTimestamp(),
        );
        if (coefficientUpdate) tx.update(bookingRef, coefficientUpdate);
      });
    });
  },

  async getAgreedMeetingPoint(rideId, passengerId) {
    const uid = requireUid();
    try {
      const snap = await getDoc(convRef(bookingIdFor(rideId, passengerId ?? uid)));
      return snap.exists() ? toConversation(snap).agreedMeetingPoint : null;
    } catch (e) {
      const err = toAppError(e);
      // Conversation inexistante et non lisible (ex. trajet d'un autre) ou accès retiré : pas d'accord connu.
      if (err.code === 'NOT_ALLOWED') return null;
      throw err;
    }
  },

  async markRead(conversationId) {
    const uid = requireUid();
    await guard(() => updateDoc(convRef(conversationId), new FieldPath('lastReadAt', uid), serverTimestamp()));
  },
};

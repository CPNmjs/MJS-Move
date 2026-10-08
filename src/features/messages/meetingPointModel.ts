/**
 * Négociation du point de rendez-vous — logique pure (testée) : statut affiché d'une carte,
 * libellés, ligne système d'acceptation, bandeau épinglé du fil, résumé « RDV 07:05 · lieu ».
 */
import { formatTime } from '@/domain/format';
import { canAcceptMeetingPoint, meetingPointStatus } from '@/services/contracts';
import type {
  BookingStatus,
  ChatMessage,
  Conversation,
  MeetingPointDetails,
  MeetingPointStatus,
  RideStatus,
} from '@/domain/types';

type NegotiationState = Pick<Conversation, 'pendingMeetingPoint' | 'agreedMeetingPoint'>;

/** « Marie P. » → « Marie » (prénom pour les libellés). */
export function firstNameOf(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first || name.trim();
}

/** « Gare de Saint-Julien · 07:05 » (sans heure : le lieu seul). */
export function meetingPointShort(p: Pick<MeetingPointDetails, 'label' | 'at'>): string {
  return p.at ? `${p.label} · ${formatTime(p.at)}` : p.label;
}

/** « RDV 07:05 · Gare de Saint-Julien » (sans heure : « RDV · lieu »). */
export function rdvSummary(p: Pick<MeetingPointDetails, 'label' | 'at'>): string {
  return p.at ? `RDV ${formatTime(p.at)} · ${p.label}` : `RDV · ${p.label}`;
}

export type CardTone = 'pending' | 'success' | 'muted' | 'neutral';

export interface MeetingPointCardView {
  /** Statut dérivé de la conversation ; null = conversation antérieure à la négociation (aucun état). */
  status: MeetingPointStatus | null;
  /** En-tête de la carte. */
  heading: string;
  /** Pastille de statut (null : aucune). */
  badge: string | null;
  tone: CardTone;
  /** Afficher « Accepter » (proposition en attente, faite par l'autre). */
  canAccept: boolean;
  /** Afficher « Proposer un autre lieu ». */
  canCounter: boolean;
}

/**
 * Vue d'une carte MEETING_POINT pour `myId`.
 * - PENDING reçue : « En attente de réponse » + Accepter / Proposer un autre lieu.
 * - PENDING envoyée : « En attente de <prénom> ».
 * - ACCEPTED : « ✅ Convenu ». SUPERSEDED : « Remplacée » (atténuée).
 * - Ancienne conversation sans état de négociation : pas de pastille, contre-proposition possible.
 */
export function meetingPointCardView(
  c: NegotiationState,
  message: Pick<ChatMessage, 'id' | 'senderId' | 'refMessageId'>,
  myId: string,
  otherName: string,
): MeetingPointCardView {
  const mine = message.senderId === myId;
  const other = firstNameOf(otherName);
  const counter = Boolean(message.refMessageId);
  const heading = mine
    ? counter
      ? 'Votre contre-proposition'
      : 'Votre proposition de point de RDV'
    : counter
      ? `Contre-proposition de ${otherName}`
      : `Point de rendez-vous proposé par ${otherName}`;

  if (!c.pendingMeetingPoint && !c.agreedMeetingPoint) {
    return { status: null, heading, badge: null, tone: 'neutral', canAccept: false, canCounter: !mine };
  }
  const status = meetingPointStatus(c, message.id);
  switch (status) {
    case 'PENDING': {
      const canAccept = canAcceptMeetingPoint(c, message.id, myId);
      return {
        status,
        heading,
        badge: canAccept ? 'En attente de réponse' : `En attente de ${other}`,
        tone: 'pending',
        canAccept,
        canCounter: canAccept,
      };
    }
    case 'ACCEPTED':
      return { status, heading, badge: '✅ Convenu', tone: 'success', canAccept: false, canCounter: false };
    case 'SUPERSEDED':
      return { status, heading, badge: 'Remplacée', tone: 'muted', canAccept: false, canCounter: false };
  }
}

/** Ligne système d'un message MEETING_POINT_ACCEPTED. */
export function acceptedLineText(message: Pick<ChatMessage, 'senderId' | 'meetingPoint'>, myId: string, otherName: string): string {
  const who = message.senderId === myId ? 'Vous avez' : `${firstNameOf(otherName)} a`;
  const where = message.meetingPoint ? ` : ${meetingPointShort(message.meetingPoint)}` : '';
  return `✅ ${who} accepté le point de RDV${where}`;
}

export type PinnedBanner =
  | { kind: 'agreed'; text: string }
  | { kind: 'pending'; messageId: string; text: string; mine: boolean };

/**
 * Bandeaux épinglés en haut du fil : RDV convenu (toujours affiché tant qu'un autre n'est pas accepté)
 * puis, s'il y en a une, la proposition en attente.
 */
export function pinnedBanners(c: NegotiationState, myId: string, otherName: string): PinnedBanner[] {
  const out: PinnedBanner[] = [];
  if (c.agreedMeetingPoint) out.push({ kind: 'agreed', text: `RDV convenu : ${meetingPointShort(c.agreedMeetingPoint)}` });
  const p = c.pendingMeetingPoint;
  if (p) {
    const mine = p.proposedBy === myId;
    const other = firstNameOf(otherName);
    out.push({
      kind: 'pending',
      messageId: p.messageId,
      mine,
      text: mine ? `Proposition en attente de la réponse de ${other}` : `Proposition en attente : ${other} attend votre réponse`,
    });
  }
  return out;
}

/**
 * Ligne d'info du bandeau « RDV convenu » : la participation du passager est recalculée depuis le point
 * accepté — seulement si une réservation active (en attente / confirmée) existe et que le trajet est OPEN.
 */
export function participationRecalcNotice(ctx: {
  hasAgreedPoint: boolean;
  rideStatus: RideStatus | null;
  bookingStatus: BookingStatus | null;
}): string | null {
  if (!ctx.hasAgreedPoint || ctx.rideStatus !== 'OPEN') return null;
  if (ctx.bookingStatus !== 'PENDING' && ctx.bookingStatus !== 'CONFIRMED') return null;
  return 'Participation recalculée depuis ce point';
}

/** Tri : heure de RDV croissante (sans heure en dernier), puis lieu. */
function byTime(a: Pick<MeetingPointDetails, 'label' | 'at'>, b: Pick<MeetingPointDetails, 'label' | 'at'>): number {
  const ta = a.at ? a.at.getTime() : Number.POSITIVE_INFINITY;
  const tb = b.at ? b.at.getTime() : Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.label.localeCompare(b.label, 'fr');
}

/**
 * Résumé du RDV de la carte « Prochain trajet » de l'accueil.
 * 1 point → « RDV 07:05 · lieu » ; plusieurs (conducteur) → « 2 points de RDV · premier : RDV 07:05 · lieu ».
 */
export function nextTripMeetingSummary(points: ReadonlyArray<Pick<MeetingPointDetails, 'label' | 'at'> | null | undefined>): string | null {
  const list = points.filter((p): p is Pick<MeetingPointDetails, 'label' | 'at'> => Boolean(p)).sort(byTime);
  const first = list[0];
  if (!first) return null;
  if (list.length === 1) return rdvSummary(first);
  return `${list.length} points de RDV · premier : ${rdvSummary(first)}`;
}

/** Id de conversation d'un trajet pour un passager (contrat : `${rideId}_${passengerId}`). */
export function conversationIdOf(rideId: string, passengerId: string): string {
  return `${rideId}_${passengerId}`;
}

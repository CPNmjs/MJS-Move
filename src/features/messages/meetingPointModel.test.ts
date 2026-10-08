import { describe, expect, it } from 'vitest';
import type { AgreedMeetingPoint, Conversation } from '@/domain/types';
import {
  acceptedLineText,
  conversationIdOf,
  firstNameOf,
  meetingPointCardView,
  meetingPointShort,
  nextTripMeetingSummary,
  participationRecalcNotice,
  pinnedBanners,
  rdvSummary,
} from './meetingPointModel';

const ME = 'p1';
const OTHER = 'd1';
const at = new Date('2026-10-08T05:05:00Z'); // 07:05 à Genève
const loc = { lat: 46.2, lng: 6.1 };

const agreed: AgreedMeetingPoint = {
  label: 'Gare de Saint-Julien',
  location: loc,
  at,
  messageId: 'm1',
  proposedBy: OTHER,
  acceptedBy: ME,
  agreedAt: new Date('2026-10-07T08:00:00Z'),
};

function state(p: Partial<Pick<Conversation, 'pendingMeetingPoint' | 'agreedMeetingPoint'>>) {
  return { pendingMeetingPoint: null, agreedMeetingPoint: null, ...p };
}

describe('libellés', () => {
  it('extrait le prénom', () => {
    expect(firstNameOf('Marie P.')).toBe('Marie');
    expect(firstNameOf('  Jean  ')).toBe('Jean');
  });
  it('résume lieu et heure', () => {
    expect(meetingPointShort({ label: 'Gare', at })).toBe('Gare · 07:05');
    expect(meetingPointShort({ label: 'Gare', at: null })).toBe('Gare');
    expect(rdvSummary({ label: 'Gare', at })).toBe('RDV 07:05 · Gare');
    expect(rdvSummary({ label: 'Gare', at: null })).toBe('RDV · Gare');
  });
  it('compose l’id de conversation', () => {
    expect(conversationIdOf('r1', 'p1')).toBe('r1_p1');
  });
});

describe('meetingPointCardView', () => {
  const msg = (id: string, senderId: string, refMessageId: string | null = null) => ({ id, senderId, refMessageId });

  it('proposition reçue en attente : Accepter + Proposer un autre lieu', () => {
    const v = meetingPointCardView(state({ pendingMeetingPoint: { messageId: 'm2', proposedBy: OTHER } }), msg('m2', OTHER), ME, 'Jean D.');
    expect(v).toMatchObject({ status: 'PENDING', badge: 'En attente de réponse', canAccept: true, canCounter: true, tone: 'pending' });
    expect(v.heading).toBe('Point de rendez-vous proposé par Jean D.');
  });
  it('ma proposition en attente : « En attente de <prénom> », pas d’action', () => {
    const v = meetingPointCardView(state({ pendingMeetingPoint: { messageId: 'm2', proposedBy: ME } }), msg('m2', ME), ME, 'Jean D.');
    expect(v).toMatchObject({ status: 'PENDING', badge: 'En attente de Jean', canAccept: false, canCounter: false });
    expect(v.heading).toBe('Votre proposition de point de RDV');
  });
  it('contre-proposition', () => {
    const c = state({ pendingMeetingPoint: { messageId: 'm3', proposedBy: OTHER } });
    expect(meetingPointCardView(c, msg('m3', OTHER, 'm2'), ME, 'Jean D.').heading).toBe('Contre-proposition de Jean D.');
    expect(meetingPointCardView(c, msg('m3', ME, 'm2'), ME, 'Jean D.').heading).toBe('Votre contre-proposition');
  });
  it('convenue', () => {
    const v = meetingPointCardView(state({ agreedMeetingPoint: agreed }), msg('m1', OTHER), ME, 'Jean D.');
    expect(v).toMatchObject({ status: 'ACCEPTED', badge: '✅ Convenu', tone: 'success', canAccept: false });
  });
  it('remplacée', () => {
    const v = meetingPointCardView(state({ agreedMeetingPoint: agreed, pendingMeetingPoint: { messageId: 'm4', proposedBy: ME } }), msg('m2', OTHER), ME, 'Jean D.');
    expect(v).toMatchObject({ status: 'SUPERSEDED', badge: 'Remplacée', tone: 'muted', canAccept: false, canCounter: false });
  });
  it('le RDV convenu reste « Convenu » pendant une nouvelle proposition', () => {
    const c = state({ agreedMeetingPoint: agreed, pendingMeetingPoint: { messageId: 'm4', proposedBy: OTHER } });
    expect(meetingPointCardView(c, msg('m1', OTHER), ME, 'Jean D.').status).toBe('ACCEPTED');
    expect(meetingPointCardView(c, msg('m4', OTHER, 'm1'), ME, 'Jean D.').canAccept).toBe(true);
  });
  it('conversation sans état de négociation (ancienne) : pas de pastille, contre-proposition possible', () => {
    const v = meetingPointCardView(state({}), msg('m0', OTHER), ME, 'Jean D.');
    expect(v).toMatchObject({ status: null, badge: null, canAccept: false, canCounter: true });
    expect(meetingPointCardView(state({}), msg('m0', ME), ME, 'Jean D.').canCounter).toBe(false);
  });
});

describe('acceptedLineText', () => {
  it('par l’autre', () => {
    expect(acceptedLineText({ senderId: OTHER, meetingPoint: { label: 'Gare', location: loc, at } }, ME, 'Jean D.')).toBe(
      '✅ Jean a accepté le point de RDV : Gare · 07:05',
    );
  });
  it('par moi, sans heure', () => {
    expect(acceptedLineText({ senderId: ME, meetingPoint: { label: 'Gare', location: loc, at: null } }, ME, 'Jean D.')).toBe(
      '✅ Vous avez accepté le point de RDV : Gare',
    );
  });
  it('sans lieu', () => {
    expect(acceptedLineText({ senderId: OTHER, meetingPoint: null }, ME, 'Jean D.')).toBe('✅ Jean a accepté le point de RDV');
  });
});

describe('pinnedBanners', () => {
  it('aucun', () => {
    expect(pinnedBanners(state({}), ME, 'Jean D.')).toEqual([]);
  });
  it('convenu puis proposition en attente', () => {
    const b = pinnedBanners(state({ agreedMeetingPoint: agreed, pendingMeetingPoint: { messageId: 'm4', proposedBy: OTHER } }), ME, 'Jean D.');
    expect(b).toEqual([
      { kind: 'agreed', text: 'RDV convenu : Gare de Saint-Julien · 07:05' },
      { kind: 'pending', messageId: 'm4', mine: false, text: 'Proposition en attente : Jean attend votre réponse' },
    ]);
  });
  it('ma proposition en attente', () => {
    const b = pinnedBanners(state({ pendingMeetingPoint: { messageId: 'm4', proposedBy: ME } }), ME, 'Jean D.');
    expect(b).toEqual([{ kind: 'pending', messageId: 'm4', mine: true, text: 'Proposition en attente de la réponse de Jean' }]);
  });
});

describe('nextTripMeetingSummary', () => {
  it('aucun point', () => {
    expect(nextTripMeetingSummary([])).toBeNull();
    expect(nextTripMeetingSummary([null, undefined])).toBeNull();
  });
  it('un point', () => {
    expect(nextTripMeetingSummary([null, agreed])).toBe('RDV 07:05 · Gare de Saint-Julien');
  });
  it('plusieurs points : le plus tôt d’abord, sans heure en dernier', () => {
    const later = { label: 'Parking', at: new Date('2026-10-08T05:20:00Z') };
    const noTime = { label: 'Arrêt', at: null };
    expect(nextTripMeetingSummary([noTime, later, agreed])).toBe('3 points de RDV · premier : RDV 07:05 · Gare de Saint-Julien');
    expect(nextTripMeetingSummary([noTime, later])).toBe('2 points de RDV · premier : RDV 07:20 · Parking');
  });
});

describe('participationRecalcNotice', () => {
  it('affichée si point convenu + réservation active + trajet ouvert', () => {
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: 'OPEN', bookingStatus: 'CONFIRMED' })).toBe(
      'Participation recalculée depuis ce point',
    );
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: 'OPEN', bookingStatus: 'PENDING' })).not.toBeNull();
  });
  it('rien sinon', () => {
    expect(participationRecalcNotice({ hasAgreedPoint: false, rideStatus: 'OPEN', bookingStatus: 'CONFIRMED' })).toBeNull();
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: 'COMPLETED', bookingStatus: 'CONFIRMED' })).toBeNull();
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: 'OPEN', bookingStatus: null })).toBeNull();
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: 'OPEN', bookingStatus: 'REJECTED' })).toBeNull();
    expect(participationRecalcNotice({ hasAgreedPoint: true, rideStatus: null, bookingStatus: 'CONFIRMED' })).toBeNull();
  });
});
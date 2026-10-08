import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/firebase', () => ({ app: {}, auth: { currentUser: null }, db: {} }));

import { AppError, canAcceptMeetingPoint, countUnread, isUnread, meetingPointStatus } from './contracts';
import type { Conversation } from '../domain/types';
import { MEETING_POINT_PREVIEW, meetingPointPreview, messagePreview, normalizeMeetingPoint, normalizeText } from './chat';

const conv = (o: Partial<Conversation> = {}): Conversation => ({
  id: 'r1_p',
  rideId: 'r1',
  driverId: 'd',
  passengerId: 'p',
  participantIds: ['d', 'p'],
  driverName: 'Dan M.',
  passengerName: 'Paul M.',
  rideLabel: 'Annemasse → MJS',
  rideDepartureAt: new Date('2030-01-01T07:00:00Z'),
  lastMessageText: null,
  lastMessageAt: new Date('2030-01-01T06:00:00Z'),
  lastSenderId: null,
  lastReadAt: { d: null, p: null },
  pendingMeetingPoint: null,
  agreedMeetingPoint: null,
  createdAt: new Date('2030-01-01T06:00:00Z'),
  ...o,
});

describe('isUnread / countUnread', () => {
  it('conversation vide (lastSenderId null, lastMessageAt = createdAt) : jamais non lue', () => {
    expect(isUnread(conv(), 'd')).toBe(false);
    expect(isUnread(conv(), 'p')).toBe(false);
  });
  it('non lu pour le destinataire seulement, jusqu’à markRead', () => {
    const c = conv({ lastSenderId: 'p', lastMessageText: 'Salut', lastMessageAt: new Date('2030-01-01T06:05:00Z') });
    expect(isUnread(c, 'p')).toBe(false);
    expect(isUnread(c, 'd')).toBe(true);
    expect(isUnread({ ...c, lastReadAt: { d: new Date('2030-01-01T06:04:00Z'), p: null } }, 'd')).toBe(true);
    expect(isUnread({ ...c, lastReadAt: { d: new Date('2030-01-01T06:05:00Z'), p: null } }, 'd')).toBe(false);
    expect(countUnread([c, conv(), c], 'd')).toBe(2);
  });
});

describe('messagePreview', () => {
  it('normalise les espaces et tronque à 120 caractères', () => {
    expect(messagePreview('TEXT', '  a\n\n b  ')).toBe('a b');
    const p = messagePreview('TEXT', 'x'.repeat(500));
    expect(p).toHaveLength(120);
    expect(p.endsWith('…')).toBe(true);
    expect(messagePreview('TEXT', 'y'.repeat(120))).toBe('y'.repeat(120));
  });
  it('point de RDV : libellé fixe', () => {
    expect(messagePreview('MEETING_POINT', 'note')).toBe(MEETING_POINT_PREVIEW);
  });
});

describe('normalizeText', () => {
  it('trim et bornes 1..1000', () => {
    expect(normalizeText('  ok ')).toBe('ok');
    expect(normalizeText('x'.repeat(1000))).toHaveLength(1000);
    expect(() => normalizeText('   ')).toThrow(AppError);
    expect(() => normalizeText('x'.repeat(1001))).toThrow(/1000/);
  });
});

describe('normalizeMeetingPoint', () => {
  const ok = { label: ' Parvis de la gare ', location: { lat: 46.199123, lng: 6.236789 }, at: null };
  it('conserve les coordonnées exactes, trim libellé et note', () => {
    expect(normalizeMeetingPoint(ok, ' Clio grise ')).toEqual({
      label: 'Parvis de la gare',
      location: { lat: 46.199123, lng: 6.236789 },
      at: null,
      note: 'Clio grise',
    });
  });
  it('rejette libellé vide, position invalide, date invalide, note trop longue', () => {
    expect(() => normalizeMeetingPoint({ ...ok, label: ' ' })).toThrow(AppError);
    expect(() => normalizeMeetingPoint({ ...ok, location: { lat: 91, lng: 0 } })).toThrow(AppError);
    expect(() => normalizeMeetingPoint({ ...ok, location: { lat: NaN, lng: 0 } })).toThrow(AppError);
    expect(() => normalizeMeetingPoint({ ...ok, at: new Date('x') })).toThrow(AppError);
    expect(() => normalizeMeetingPoint(ok, 'n'.repeat(301))).toThrow(/300/);
  });
});

describe('meetingPointStatus / canAcceptMeetingPoint', () => {
  const agreed = {
    label: 'Parvis',
    location: { lat: 46.1, lng: 6.2 },
    at: null,
    messageId: 'm1',
    proposedBy: 'd',
    acceptedBy: 'p',
    agreedAt: new Date('2030-01-01T06:10:00Z'),
  };
  it('aucune négociation : toute carte est SUPERSEDED, rien à accepter', () => {
    expect(meetingPointStatus(conv(), 'm1')).toBe('SUPERSEDED');
    expect(canAcceptMeetingPoint(conv(), 'm1', 'p')).toBe(false);
  });
  it('proposition en attente : PENDING, acceptable par l’autre seulement', () => {
    const c = conv({ pendingMeetingPoint: { messageId: 'm2', proposedBy: 'd' } });
    expect(meetingPointStatus(c, 'm2')).toBe('PENDING');
    expect(meetingPointStatus(c, 'm1')).toBe('SUPERSEDED');
    expect(canAcceptMeetingPoint(c, 'm2', 'p')).toBe(true);
    expect(canAcceptMeetingPoint(c, 'm2', 'd')).toBe(false);
    expect(canAcceptMeetingPoint(c, 'm1', 'p')).toBe(false);
  });
  it('accord : ACCEPTED, plus acceptable ; renégociation en cours', () => {
    const c = conv({ agreedMeetingPoint: agreed });
    expect(meetingPointStatus(c, 'm1')).toBe('ACCEPTED');
    expect(canAcceptMeetingPoint(c, 'm1', 'p')).toBe(false);
    const r = conv({ agreedMeetingPoint: agreed, pendingMeetingPoint: { messageId: 'm3', proposedBy: 'p' } });
    expect(meetingPointStatus(r, 'm1')).toBe('ACCEPTED');
    expect(meetingPointStatus(r, 'm3')).toBe('PENDING');
    expect(canAcceptMeetingPoint(r, 'm3', 'd')).toBe(true);
  });
});

describe('meetingPointPreview', () => {
  it('libellés par étape', () => {
    expect(meetingPointPreview('PROPOSED', 'Gare')).toBe('📍 Point de RDV proposé : Gare');
    expect(meetingPointPreview('COUNTER', 'Gare')).toBe('📍 Contre-proposition : Gare');
    expect(meetingPointPreview('ACCEPTED', ' Gare  du\nNord ')).toBe('✅ Point de RDV convenu : Gare du Nord');
  });
  it('tronqué à 120 unités sans couper un emoji', () => {
    const p = meetingPointPreview('PROPOSED', 'x'.repeat(200));
    expect(p.length).toBeLessThanOrEqual(120);
    expect(p.endsWith('…')).toBe(true);
    const e = meetingPointPreview('ACCEPTED', '🚗'.repeat(100));
    expect(e.length).toBeLessThanOrEqual(120);
    expect(e).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});

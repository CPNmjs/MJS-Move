import { describe, expect, it } from 'vitest';
import type { ChatMessage, Conversation } from '@/domain/types';
import {
  buildMapLinks,
  chatLoadErrorMessage,
  endSentence,
  dayLabel,
  formatRelativeTime,
  groupByDay,
  interlocutorOf,
  isNearBottom,
  isSendShortcut,
  mapPlatform,
  meetingDate,
  meetingPointClipboardText,
  mergeMessages,
  previewOf,
  rideLinkOf,
  rideSummary,
  validateText,
} from './chatModel';

// Mercredi 7 octobre 2026, 10:00 à Genève (UTC+2).
const NOW = new Date('2026-10-07T08:00:00Z');

function msg(id: string, iso: string, senderId = 'a', text = 'Salut'): ChatMessage {
  return { id, senderId, kind: 'TEXT', text, meetingPoint: null, refMessageId: null, createdAt: new Date(iso) };
}

const conv: Conversation = {
  id: 'r1_p1',
  rideId: 'r1',
  driverId: 'd1',
  passengerId: 'p1',
  participantIds: ['d1', 'p1'],
  driverName: 'Jean D.',
  passengerName: 'Marie P.',
  rideLabel: 'Saint-Julien → MJS',
  rideDepartureAt: new Date('2026-10-08T05:45:00Z'),
  lastMessageText: 'On se retrouve où ?',
  lastMessageAt: new Date('2026-10-07T07:30:00Z'),
  lastSenderId: 'p1',
  lastReadAt: {},
  pendingMeetingPoint: null,
  agreedMeetingPoint: null,
  createdAt: new Date('2026-10-07T07:00:00Z'),
};

describe('validateText', () => {
  it('refuse un message vide ou fait d’espaces', () => {
    expect(validateText('   ').ok).toBe(false);
    expect(validateText('   ').error).toBeNull();
  });
  it('accepte 1000 caractères et rogne les espaces', () => {
    const v = validateText(`  ${'a'.repeat(1000)}  `);
    expect(v.ok).toBe(true);
    expect(v.value).toHaveLength(1000);
    expect(v.remaining).toBe(0);
  });
  it('refuse au-delà du maximum avec un message', () => {
    const v = validateText('a'.repeat(1002));
    expect(v.ok).toBe(false);
    expect(v.remaining).toBe(-2);
    expect(v.error).toBe('2 caractères en trop (maximum 1000).');
    expect(validateText('a'.repeat(301), 300, true).error).toBe('1 caractère en trop (maximum 300).');
  });
  it('note facultative : vide autorisé', () => {
    expect(validateText('', 300, true).ok).toBe(true);
  });
});

describe('isSendShortcut', () => {
  it('Entrée envoie, Maj+Entrée non, composition IME non', () => {
    expect(isSendShortcut({ key: 'Enter', shiftKey: false })).toBe(true);
    expect(isSendShortcut({ key: 'Enter', shiftKey: true })).toBe(false);
    expect(isSendShortcut({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false);
    expect(isSendShortcut({ key: 'a', shiftKey: false })).toBe(false);
  });
});

describe('dates', () => {
  it('dayLabel : aujourd’hui, hier, jour court, année différente', () => {
    expect(dayLabel(new Date('2026-10-07T05:00:00Z'), NOW)).toBe('Aujourd’hui');
    expect(dayLabel(new Date('2026-10-06T21:30:00Z'), NOW)).toBe('Hier'); // 23:30 à Genève
    expect(dayLabel(new Date('2026-10-06T22:30:00Z'), NOW)).toBe('Aujourd’hui'); // 00:30 le 7
    expect(dayLabel(new Date('2026-10-05T10:00:00Z'), NOW)).toBe('Lun. 5 oct.');
    expect(dayLabel(new Date('2025-10-05T10:00:00Z'), NOW)).toBe('5 oct. 2025');
  });
  it('formatRelativeTime', () => {
    expect(formatRelativeTime(new Date(NOW.getTime() - 20_000), NOW)).toBe('À l’instant');
    expect(formatRelativeTime(new Date(NOW.getTime() - 5 * 60_000), NOW)).toBe('5 min');
    expect(formatRelativeTime(new Date('2026-10-07T05:15:00Z'), NOW)).toBe('07:15');
    expect(formatRelativeTime(new Date('2026-10-06T15:00:00Z'), NOW)).toBe('Hier');
    expect(formatRelativeTime(new Date('2026-10-02T15:00:00Z'), NOW)).toBe('Ven. 2 oct.');
  });
  it('meetingDate : jour du trajet + heure saisie (Europe/Zurich)', () => {
    const ride = new Date('2026-10-08T05:45:00Z'); // 07:45 à Genève
    expect(meetingDate(ride, '07:35')?.toISOString()).toBe('2026-10-08T05:35:00.000Z');
    expect(meetingDate(ride, '')).toBeNull();
    expect(meetingDate(ride, '25:00')).toBeUndefined();
  });
});

describe('groupByDay / mergeMessages', () => {
  it('regroupe par jour local', () => {
    const groups = groupByDay(
      [msg('1', '2026-10-06T10:00:00Z'), msg('2', '2026-10-06T21:30:00Z'), msg('3', '2026-10-06T22:30:00Z')],
      NOW,
    );
    expect(groups.map((g) => [g.label, g.messages.length])).toEqual([
      ['Hier', 2],
      ['Aujourd’hui', 1],
    ]);
  });
  it('dédoublonne anciens + temps réel et trie', () => {
    const out = mergeMessages([msg('1', '2026-10-07T07:00:00Z'), msg('2', '2026-10-07T07:01:00Z')], [msg('2', '2026-10-07T07:01:00Z'), msg('3', '2026-10-07T07:02:00Z')], [], 'me');
    expect(out.map((m) => m.id)).toEqual(['1', '2', '3']);
  });
  it('remplace l’envoi optimiste par le message réel', () => {
    const pending = [
      { tempId: 't1', text: 'Devant la boulangerie', createdAt: new Date('2026-10-07T07:05:00Z'), status: 'sending' as const },
      { tempId: 't2', text: 'Et toi ?', createdAt: new Date('2026-10-07T07:06:00Z'), status: 'failed' as const },
    ];
    const live = [msg('9', '2026-10-07T07:05:01Z', 'me', 'Devant la boulangerie')];
    const out = mergeMessages([], live, pending, 'me');
    expect(out.map((m) => [m.id, m.local])).toEqual([
      ['9', undefined],
      ['t2', 'failed'],
    ]);
  });
  it('ne confond pas un ancien message identique avec un envoi en cours', () => {
    const pending = [{ tempId: 't1', text: 'OK', createdAt: new Date('2026-10-07T07:05:00Z'), status: 'sending' as const }];
    const out = mergeMessages([], [msg('1', '2026-10-07T06:00:00Z', 'me', 'OK')], pending, 'me');
    expect(out.map((m) => m.id)).toEqual(['1', 't1']);
  });
  it('isNearBottom', () => {
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1500, clientHeight: 560 })).toBe(true);
    expect(isNearBottom({ scrollTop: 500, scrollHeight: 1500, clientHeight: 560 })).toBe(false);
  });
});

describe('conversation', () => {
  it('interlocuteur et lien vers la fiche trajet selon le rôle', () => {
    expect(interlocutorOf(conv, 'p1')).toEqual({ name: 'Jean D.', role: 'driver', roleLabel: 'Conducteur' });
    expect(interlocutorOf(conv, 'd1').name).toBe('Marie P.');
    expect(rideLinkOf(conv, 'p1')).toBe('/rides/r1');
    expect(rideLinkOf(conv, 'd1')).toBe('/my-rides/r1');
  });
  it('aperçu', () => {
    expect(previewOf(conv, 'd1')).toBe('On se retrouve où ?');
    expect(previewOf(conv, 'p1')).toBe('Vous : On se retrouve où ?');
    expect(previewOf({ ...conv, lastMessageText: null }, 'p1')).toBe('Aucun message pour l’instant');
  });
  it('résumé du trajet', () => {
    expect(rideSummary(conv, NOW)).toBe('Saint-Julien → MJS · Jeu. 8 oct. à 07:45');
  });
});

describe('point de rendez-vous', () => {
  it('construit les liens de carte', () => {
    const l = buildMapLinks({ lat: 46.1664712345, lng: 6.10758 }, 'Gare de Lancy-Bachet');
    expect(l.osm).toBe('https://www.openstreetmap.org/?mlat=46.166471&mlon=6.10758#map=17/46.166471/6.10758');
    expect(l.google).toBe('https://www.google.com/maps/search/?api=1&query=46.166471%2C6.10758');
    expect(l.apple).toBe('https://maps.apple.com/?ll=46.166471,6.10758&q=Gare%20de%20Lancy-Bachet');
    expect(l.geo).toBe('geo:46.166471,6.10758?q=46.166471,6.10758(Gare%20de%20Lancy-Bachet)');
  });
  it('plateforme', () => {
    expect(mapPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('apple');
    expect(mapPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('android');
    expect(mapPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
  });
  it('texte copié', () => {
    expect(meetingPointClipboardText({ label: 'Parking P+R', location: { lat: 46.2, lng: 6.1 } })).toBe('Parking P+R (46.2, 6.1)');
  });
});

describe('endSentence', () => {
  it('ne double pas le point final', () => {
    expect(endSentence('Le Mar. 13 oct.')).toBe('Le Mar. 13 oct.');
    expect(endSentence('Pour le trajet du 13 octobre')).toBe('Pour le trajet du 13 octobre.');
  });
});

describe('chatLoadErrorMessage', () => {
  it('conseil réseau seulement pour NETWORK', () => {
    expect(chatLoadErrorMessage({ code: 'NETWORK' }, 'vos conversations')).toContain('Vérifiez votre connexion');
    expect(chatLoadErrorMessage({ code: 'UNKNOWN' }, 'vos conversations')).toContain('Messagerie momentanément indisponible');
    expect(chatLoadErrorMessage({ code: 'NOT_ALLOWED' }, 'les messages')).not.toContain('connexion');
    expect(chatLoadErrorMessage(null, 'les messages')).toContain('momentanément indisponible');
  });
});
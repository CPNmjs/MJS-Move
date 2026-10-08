/**
 * Security Rules — messagerie trajet (conversations + messages).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { createEnv, dbAs, inOneDay, seed, seedBooking, seedRide, seedUser } from './helpers';

let env: RulesTestEnvironment;
let DEP: Timestamp;
const CID = 'r1_alice';

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  DEP = inOneDay();
  for (const u of ['driver', 'alice', 'bob', 'eve']) await seedUser(env, u);
  await seedUser(env, 'admin', { role: 'ADMIN' });
  await seedUser(env, 'pending', { active: false });
  await seedRide(env, 'r1', 'driver', { departureAt: DEP });
});

function convData(passengerId: string, overrides: Record<string, unknown> = {}) {
  return {
    rideId: 'r1',
    driverId: 'driver',
    passengerId,
    participantIds: ['driver', passengerId],
    driverName: 'Driver T.',
    passengerName: `${passengerId} T.`,
    rideLabel: 'Annemasse → MJS',
    rideDepartureAt: DEP,
    lastMessageText: null,
    lastMessageAt: serverTimestamp(),
    lastSenderId: null,
    lastMessageId: null,
    lastReadAt: { driver: null, [passengerId]: null },
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedConv(passengerId = 'alice', overrides: Record<string, unknown> = {}) {
  await seed(env, async (db) => {
    await setDoc(
      doc(db, 'conversations', `r1_${passengerId}`),
      convData(passengerId, { lastMessageAt: Timestamp.now(), createdAt: Timestamp.now(), ...overrides }),
    );
  });
}

async function seedMessage(id = 'm0', senderId = 'driver') {
  await seed(env, async (db) => {
    await setDoc(doc(db, 'conversations', CID, 'messages', id), {
      senderId,
      kind: 'TEXT',
      text: 'Bonjour',
      meetingPoint: null,
      createdAt: Timestamp.now(),
    });
  });
}

/** Envoi tel que fait par chatService (batch message + conversation). */
function sendBatch(
  db: Firestore,
  senderId: string,
  msg: Record<string, unknown> = {},
  convPatch: Record<string, unknown> | null = {},
  messageId?: string,
) {
  const batch = writeBatch(db);
  const mRef = messageId ? doc(db, 'conversations', CID, 'messages', messageId) : doc(collection(db, 'conversations', CID, 'messages'));
  batch.set(mRef, {
    senderId,
    kind: 'TEXT',
    text: 'RDV devant la boulangerie',
    meetingPoint: null,
    createdAt: serverTimestamp(),
    ...msg,
  });
  if (convPatch) {
    const { [NO_PENDING]: noPending, ...patch } = convPatch;
    batch.update(doc(db, 'conversations', CID), {
      lastMessageText: 'RDV devant la boulangerie',
      lastMessageAt: serverTimestamp(),
      lastSenderId: senderId,
      lastMessageId: mRef.id,
      [`lastReadAt.${senderId}`]: serverTimestamp(),
      // Une carte MEETING_POINT devient la proposition en attente (comme chatService.sendMeetingPoint).
      ...(msg.kind === 'MEETING_POINT' && !noPending ? { pendingMeetingPoint: { messageId: mRef.id, proposedBy: senderId } } : {}),
      ...patch,
    });
  }
  return batch.commit();
}
/** Clé de convPatch : ne pas poser pendingMeetingPoint automatiquement. */
const NO_PENDING = '__noPending';

describe('conversations — création', () => {
  it('passager : crée sa conversation sur un trajet OPEN', async () => {
    await assertSucceeds(setDoc(doc(dbAs(env, 'alice'), 'conversations', CID), convData('alice')));
  });

  it('passager : lecture d’un id inexistant à lui (transaction idempotente) OK, celui d’un autre refusé', async () => {
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'conversations', CID)));
    await assertFails(getDoc(doc(dbAs(env, 'eve'), 'conversations', CID)));
    // Le conducteur du trajet peut sonder (il va créer)
    await assertSucceeds(getDoc(doc(dbAs(env, 'driver'), 'conversations', CID)));
  });

  it('passager : refusé si trajet non OPEN', async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, status: 'CANCELLED' });
    await assertFails(setDoc(doc(dbAs(env, 'alice'), 'conversations', CID), convData('alice')));
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, status: 'COMPLETED' });
    await assertFails(setDoc(doc(dbAs(env, 'alice'), 'conversations', CID), convData('alice')));
  });

  it('passager : refusé pour un autre passager, un mauvais id, un mauvais conducteur ou des champs truqués', async () => {
    const db = dbAs(env, 'alice');
    await assertFails(setDoc(doc(db, 'conversations', 'r1_bob'), convData('bob')));
    await assertFails(setDoc(doc(db, 'conversations', 'r1_x'), convData('alice')));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { driverId: 'eve', participantIds: ['eve', 'alice'], lastReadAt: { eve: null, alice: null } })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { participantIds: ['alice', 'driver'] })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { participantIds: ['driver', 'alice', 'eve'] })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { lastMessageText: 'faux', lastSenderId: 'driver' })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { lastReadAt: { driver: null, alice: Timestamp.now() } })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { rideDepartureAt: Timestamp.now() })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { extra: 1 })));
  });

  it('conducteur : sur son propre trajet "en passager" refusé', async () => {
    await assertFails(
      setDoc(doc(dbAs(env, 'driver'), 'conversations', 'r1_driver'), convData('driver', { participantIds: ['driver', 'driver'], lastReadAt: { driver: null } })),
    );
  });

  it('conducteur : refusé sans booking, accepté avec booking (même trajet non OPEN)', async () => {
    const db = dbAs(env, 'driver');
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice')));
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { status: 'CONFIRMED' });
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, status: 'COMPLETED' });
    await assertSucceeds(setDoc(doc(db, 'conversations', CID), convData('alice')));
  });

  it('un tiers ne peut pas créer la conversation d’un trajet qui ne le concerne pas', async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP);
    await assertFails(setDoc(doc(dbAs(env, 'eve'), 'conversations', CID), convData('alice')));
  });

  it('compte inactif : création refusée', async () => {
    await assertFails(setDoc(doc(dbAs(env, 'pending'), 'conversations', 'r1_pending'), convData('pending')));
  });
});

describe('conversations — lecture', () => {
  beforeEach(async () => {
    await seedConv('alice');
    await seedConv('bob');
  });

  it('participants : get + liste array-contains', async () => {
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'conversations', CID)));
    await assertSucceeds(getDoc(doc(dbAs(env, 'driver'), 'conversations', CID)));
    const db = dbAs(env, 'driver');
    await assertSucceeds(
      getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', 'driver'), orderBy('lastMessageAt', 'desc'))),
    );
  });

  it('non-participant : ni get ni liste', async () => {
    const db = dbAs(env, 'bob');
    await assertFails(getDoc(doc(db, 'conversations', CID)));
    await assertFails(getDocs(collection(db, 'conversations')));
    await assertFails(getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', 'alice'))));
    await assertFails(getDocs(query(collection(db, 'conversations'), where('rideId', '==', 'r1'))));
  });

  it('ADMIN : aucun accès', async () => {
    const db = dbAs(env, 'admin');
    await assertFails(getDoc(doc(db, 'conversations', CID)));
    await assertFails(getDocs(collection(db, 'conversations')));
    await seedMessage();
    await assertFails(getDocs(collection(db, 'conversations', CID, 'messages')));
  });

  it('participant devenu inactif : plus aucun accès', async () => {
    await seedUser(env, 'alice', { active: false, approvedAt: Timestamp.now() });
    const db = dbAs(env, 'alice');
    await assertFails(getDoc(doc(db, 'conversations', CID)));
    await assertFails(getDocs(query(collection(db, 'conversations'), where('participantIds', 'array-contains', 'alice'))));
    await assertFails(getDocs(collection(db, 'conversations', CID, 'messages')));
    await assertFails(sendBatch(db, 'alice'));
  });
});

describe('messages', () => {
  beforeEach(async () => {
    await seedConv('alice');
  });

  it('participants : lecture ; non-participant : refus', async () => {
    await seedMessage();
    await assertSucceeds(getDocs(query(collection(dbAs(env, 'alice'), 'conversations', CID, 'messages'), orderBy('createdAt', 'desc'))));
    await assertSucceeds(getDoc(doc(dbAs(env, 'driver'), 'conversations', CID, 'messages', 'm0')));
    await assertFails(getDoc(doc(dbAs(env, 'eve'), 'conversations', CID, 'messages', 'm0')));
    await assertFails(getDocs(collection(dbAs(env, 'eve'), 'conversations', CID, 'messages')));
  });

  it('envoi texte (batch) par le passager et le conducteur', async () => {
    await assertSucceeds(sendBatch(dbAs(env, 'alice'), 'alice'));
    await assertSucceeds(sendBatch(dbAs(env, 'driver'), 'driver'));
  });

  it('envoi point de RDV (coordonnées non arrondies, heure optionnelle)', async () => {
    const db = dbAs(env, 'driver');
    await assertSucceeds(
      sendBatch(
        db,
        'driver',
        { kind: 'MEETING_POINT', text: 'Je serai garé côté parking', meetingPoint: { label: 'Gare d’Annemasse, parvis', location: { lat: 46.199123, lng: 6.236789 }, at: DEP } },
        { lastMessageText: '📍 Point de rendez-vous' },
      ),
    );
    await assertSucceeds(
      sendBatch(db, 'driver', { kind: 'MEETING_POINT', text: '', meetingPoint: { label: 'Parvis', location: { lat: 46.1, lng: 6.2 }, at: null } }, { lastMessageText: '📍 Point de rendez-vous' }),
    );
  });

  it('point de RDV incohérent refusé', async () => {
    const db = dbAs(env, 'alice');
    const mp = { label: 'Parvis', location: { lat: 46.1, lng: 6.2 }, at: null };
    await assertFails(sendBatch(db, 'alice', { kind: 'TEXT', meetingPoint: mp }));
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT', meetingPoint: null }));
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT', meetingPoint: { ...mp, label: '' } }));
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT', meetingPoint: { ...mp, location: { lat: 123, lng: 6 } } }));
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT', meetingPoint: { ...mp, at: 'demain' } }));
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT', text: 'x'.repeat(301), meetingPoint: mp }));
    await assertFails(sendBatch(db, 'alice', { kind: 'AUDIO' }));
  });

  it('contraintes de taille du texte', async () => {
    const db = dbAs(env, 'alice');
    await assertSucceeds(sendBatch(db, 'alice', { text: 'x'.repeat(1000) }, { lastMessageText: 'x'.repeat(120) }));
    await assertFails(sendBatch(db, 'alice', { text: 'x'.repeat(1001) }));
    await assertFails(sendBatch(db, 'alice', { text: '' }));
    await assertFails(sendBatch(db, 'alice', { text: '   ' }));
    await assertFails(sendBatch(db, 'alice', {}, { lastMessageText: 'x'.repeat(121) }));
  });

  it('usurpation de senderId refusée', async () => {
    await assertFails(sendBatch(dbAs(env, 'alice'), 'driver'));
    await assertFails(sendBatch(dbAs(env, 'alice'), 'alice', { senderId: 'driver' }));
    await assertFails(sendBatch(dbAs(env, 'alice'), 'alice', {}, { lastSenderId: 'driver' }));
  });

  it('createdAt client refusé', async () => {
    await assertFails(sendBatch(dbAs(env, 'alice'), 'alice', { createdAt: Timestamp.now() }));
  });

  it('message seul (sans mise à jour de la conversation) refusé ; aperçu sans message refusé', async () => {
    await assertFails(sendBatch(dbAs(env, 'alice'), 'alice', {}, null));
    await assertFails(
      updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), {
        lastMessageText: 'faux',
        lastMessageAt: serverTimestamp(),
        lastSenderId: 'alice',
        lastMessageId: 'inexistant',
      }),
    );
    // Pointer vers un message déjà existant refusé
    await seedMessage('m0', 'alice');
    await assertFails(
      updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), {
        lastMessageText: 'faux',
        lastMessageAt: serverTimestamp(),
        lastSenderId: 'alice',
        lastMessageId: 'm0',
      }),
    );
  });

  it('non-participant et ADMIN ne peuvent pas écrire', async () => {
    await assertFails(sendBatch(dbAs(env, 'eve'), 'eve'));
    await assertFails(sendBatch(dbAs(env, 'admin'), 'admin'));
  });

  it('messages immuables : ni update ni delete', async () => {
    await seedMessage('m0', 'alice');
    const db = dbAs(env, 'alice');
    await assertFails(updateDoc(doc(db, 'conversations', CID, 'messages', 'm0'), { text: 'modifié' }));
    await assertFails(deleteDoc(doc(db, 'conversations', CID, 'messages', 'm0')));
  });
});

describe('conversations — mise à jour / suppression', () => {
  beforeEach(async () => {
    await seedConv('alice');
  });

  it('markRead : sa propre clé à l’heure serveur', async () => {
    await assertSucceeds(updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), new FieldPath('lastReadAt', 'alice'), serverTimestamp()));
    await assertSucceeds(updateDoc(doc(dbAs(env, 'driver'), 'conversations', CID), new FieldPath('lastReadAt', 'driver'), serverTimestamp()));
  });

  it('lastReadAt d’autrui, date client ou nouvelle clé refusés', async () => {
    const db = dbAs(env, 'alice');
    await assertFails(updateDoc(doc(db, 'conversations', CID), new FieldPath('lastReadAt', 'driver'), serverTimestamp()));
    await assertFails(updateDoc(doc(db, 'conversations', CID), new FieldPath('lastReadAt', 'alice'), Timestamp.fromMillis(Date.now() + 3600_000)));
    await assertFails(updateDoc(doc(db, 'conversations', CID), new FieldPath('lastReadAt', 'eve'), serverTimestamp()));
    await assertFails(updateDoc(doc(dbAs(env, 'eve'), 'conversations', CID), new FieldPath('lastReadAt', 'eve'), serverTimestamp()));
  });

  it('champs structurels non modifiables', async () => {
    const db = dbAs(env, 'driver');
    await assertFails(updateDoc(doc(db, 'conversations', CID), { participantIds: ['driver', 'eve'] }));
    await assertFails(updateDoc(doc(db, 'conversations', CID), { passengerName: 'Autre' }));
    await assertFails(updateDoc(doc(db, 'conversations', CID), { rideLabel: 'X → Y' }));
  });

  it('suppression refusée (participants et ADMIN)', async () => {
    await assertFails(deleteDoc(doc(dbAs(env, 'alice'), 'conversations', CID)));
    await assertFails(deleteDoc(doc(dbAs(env, 'driver'), 'conversations', CID)));
    await assertFails(deleteDoc(doc(dbAs(env, 'admin'), 'conversations', CID)));
  });
});

describe('point de RDV — négociation', () => {
  const MP = { label: 'Gare d’Annemasse, parvis', location: { lat: 46.199123, lng: 6.236789 }, at: Timestamp.fromMillis(Date.UTC(2030, 0, 1, 6, 50)) };
  const MP2 = { label: 'Parking Migros', location: { lat: 46.2, lng: 6.24 }, at: null };

  beforeEach(async () => {
    await seedConv('alice', { pendingMeetingPoint: null, agreedMeetingPoint: null });
  });

  const convOf = async () =>
    (await getDoc(doc(dbAs(env, 'alice'), 'conversations', CID))).data() as Record<string, unknown>;

  function propose(db: Firestore, senderId: string, id: string, mp: Record<string, unknown> = MP, refMessageId: string | null = null, convPatch: Record<string, unknown> = {}) {
    return sendBatch(db, senderId, { kind: 'MEETING_POINT', text: '', meetingPoint: mp, refMessageId }, { lastMessageText: '📍 Point de RDV proposé : x', ...convPatch }, id);
  }

  function accept(
    db: Firestore,
    me: string,
    cardId: string,
    proposedBy: string,
    o: { mp?: Record<string, unknown>; ackId?: string; agreed?: Record<string, unknown>; ack?: Record<string, unknown>; conv?: Record<string, unknown> } = {},
  ) {
    const mp = o.mp ?? MP;
    const batch = writeBatch(db);
    const ackRef = doc(db, 'conversations', CID, 'messages', o.ackId ?? `ack_${cardId}`);
    batch.set(ackRef, { senderId: me, kind: 'MEETING_POINT_ACCEPTED', text: '', meetingPoint: mp, refMessageId: cardId, createdAt: serverTimestamp(), ...o.ack });
    batch.update(doc(db, 'conversations', CID), {
      agreedMeetingPoint: { ...mp, messageId: cardId, proposedBy, acceptedBy: me, agreedAt: serverTimestamp(), ...o.agreed },
      pendingMeetingPoint: null,
      lastMessageText: '✅ Point de RDV convenu : x',
      lastMessageAt: serverTimestamp(),
      lastSenderId: me,
      lastMessageId: ackRef.id,
      [`lastReadAt.${me}`]: serverTimestamp(),
      ...o.conv,
    });
    return batch.commit();
  }

  it('création : champs de négociation null acceptés, non null refusés', async () => {
    await env.clearFirestore();
    for (const u of ['driver', 'alice']) await seedUser(env, u);
    await seedRide(env, 'r1', 'driver', { departureAt: DEP });
    const db = dbAs(env, 'alice');
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { pendingMeetingPoint: { messageId: 'x', proposedBy: 'alice' }, agreedMeetingPoint: null })));
    await assertFails(setDoc(doc(db, 'conversations', CID), convData('alice', { pendingMeetingPoint: null, agreedMeetingPoint: { ...MP, messageId: 'x' } })));
    await assertSucceeds(setDoc(doc(db, 'conversations', CID), convData('alice', { pendingMeetingPoint: null, agreedMeetingPoint: null })));
  });

  it('proposition : devient la proposition en attente (couplage strict)', async () => {
    const db = dbAs(env, 'driver');
    await assertSucceeds(propose(db, 'driver', 'm1'));
    expect((await convOf()).pendingMeetingPoint).toEqual({ messageId: 'm1', proposedBy: 'driver' });
    // Carte sans mise à jour de pendingMeetingPoint, ou pending incohérent : refusé
    await assertFails(propose(db, 'driver', 'm2', MP, null, { [NO_PENDING]: true }));
    await assertFails(propose(db, 'driver', 'm3', MP, null, { pendingMeetingPoint: { messageId: 'm3', proposedBy: 'alice' } }));
    await assertFails(propose(db, 'driver', 'm4', MP, null, { pendingMeetingPoint: { messageId: 'm1', proposedBy: 'driver' } }));
    await assertFails(propose(db, 'driver', 'm5', MP, null, { pendingMeetingPoint: { messageId: 'm5', proposedBy: 'driver', extra: 1 } }));
    // pending pointant vers un message TEXT : refusé
    await assertFails(sendBatch(db, 'driver', {}, { pendingMeetingPoint: { messageId: 'm6', proposedBy: 'driver' } }, 'm6'));
    // Modifier / annuler pending sans message : refusé
    await assertFails(updateDoc(doc(db, 'conversations', CID), { pendingMeetingPoint: null }));
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), { pendingMeetingPoint: { messageId: 'm1', proposedBy: 'alice' } }));
  });

  it('refMessageId : facultatif sur MEETING_POINT (carte existante), interdit sur TEXT', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    await assertFails(propose(dbAs(env, 'alice'), 'alice', 'm2', MP2, 'inexistant'));
    await assertSucceeds(sendBatch(dbAs(env, 'alice'), 'alice', {}, {}, 't1'));
    await assertFails(propose(dbAs(env, 'alice'), 'alice', 'm2', MP2, 't1')); // référence un TEXT
    await assertFails(sendBatch(dbAs(env, 'alice'), 'alice', { refMessageId: 'm1' }));
    await assertSucceeds(sendBatch(dbAs(env, 'alice'), 'alice', { refMessageId: null }));
  });

  it('accepter sa propre proposition : refusé ; tiers : refusé', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    await assertFails(accept(dbAs(env, 'driver'), 'driver', 'm1', 'driver'));
    await assertFails(accept(dbAs(env, 'eve'), 'eve', 'm1', 'driver'));
    await assertFails(accept(dbAs(env, 'admin'), 'admin', 'm1', 'driver'));
  });

  it('destinataire : accepte ; double acceptation refusée', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    await assertSucceeds(accept(dbAs(env, 'alice'), 'alice', 'm1', 'driver'));
    const c = await convOf();
    expect(c.pendingMeetingPoint).toBeNull();
    expect(c.agreedMeetingPoint).toMatchObject({ label: MP.label, location: MP.location, messageId: 'm1', proposedBy: 'driver', acceptedBy: 'alice' });
    await assertFails(accept(dbAs(env, 'alice'), 'alice', 'm1', 'driver', { ackId: 'ack_bis' }));
    // L'accord n'est pas modifiable directement
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), { 'agreedMeetingPoint.label': 'Ailleurs' }));
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'conversations', CID), { agreedMeetingPoint: null }));
  });

  it('contre-proposition : remplace la proposition en attente ; la carte remplacée ne peut plus être acceptée', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    await assertSucceeds(propose(dbAs(env, 'alice'), 'alice', 'm2', MP2, 'm1'));
    expect((await convOf()).pendingMeetingPoint).toEqual({ messageId: 'm2', proposedBy: 'alice' });
    // alice ne peut pas accepter m1 (remplacée) ni m2 (la sienne)
    await assertFails(accept(dbAs(env, 'alice'), 'alice', 'm1', 'driver'));
    await assertFails(accept(dbAs(env, 'alice'), 'alice', 'm2', 'alice', { mp: MP2 }));
    // le conducteur ne peut plus accepter… sa propre m1, mais accepte m2
    await assertFails(accept(dbAs(env, 'driver'), 'driver', 'm1', 'driver'));
    await assertSucceeds(accept(dbAs(env, 'driver'), 'driver', 'm2', 'alice', { mp: MP2 }));
    expect((await convOf()).agreedMeetingPoint).toMatchObject({ label: MP2.label, at: null, messageId: 'm2', proposedBy: 'alice', acceptedBy: 'driver' });
    // Renégociation : une nouvelle proposition laisse l'accord en place jusqu'à acceptation
    await assertSucceeds(propose(dbAs(env, 'alice'), 'alice', 'm3', MP, 'm2'));
    const c = await convOf();
    expect(c.pendingMeetingPoint).toEqual({ messageId: 'm3', proposedBy: 'alice' });
    expect((c.agreedMeetingPoint as { messageId: string }).messageId).toBe('m2');
    await assertSucceeds(accept(dbAs(env, 'driver'), 'driver', 'm3', 'alice'));
  });

  it('accord falsifié refusé (lieu, proposant, date, champs)', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    const db = dbAs(env, 'alice');
    const fake = { ...MP, label: 'Ailleurs' };
    await assertFails(accept(db, 'alice', 'm1', 'driver', { mp: fake })); // ack + accord cohérents entre eux mais ≠ carte
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { label: 'Ailleurs' } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { location: { lat: 46.3, lng: 6.2 } } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { at: null } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { ack: { meetingPoint: fake } }));
    await assertFails(accept(db, 'alice', 'm1', 'alice'));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { acceptedBy: 'driver' } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { agreedAt: Timestamp.now() } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { agreed: { extra: 1 } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { conv: { pendingMeetingPoint: { messageId: 'm1', proposedBy: 'driver' } } }));
    await assertSucceeds(accept(db, 'alice', 'm1', 'driver'));
  });

  it('acceptation sans message MEETING_POINT_ACCEPTED (ou message incohérent) refusée', async () => {
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    const db = dbAs(env, 'alice');
    await assertFails(accept(db, 'alice', 'm1', 'driver', { ack: { kind: 'TEXT', text: 'ok', meetingPoint: null, refMessageId: null } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { ack: { refMessageId: 'autre' } }));
    await assertFails(accept(db, 'alice', 'm1', 'driver', { ack: { text: 'Parfait' } }));
    // Accord seul (sans message ni aperçu)
    await assertFails(
      updateDoc(doc(db, 'conversations', CID), {
        agreedMeetingPoint: { ...MP, messageId: 'm1', proposedBy: 'driver', acceptedBy: 'alice', agreedAt: serverTimestamp() },
        pendingMeetingPoint: null,
      }),
    );
    // Message ACCEPTED sans accord dans le batch
    await assertFails(sendBatch(db, 'alice', { kind: 'MEETING_POINT_ACCEPTED', text: '', meetingPoint: MP, refMessageId: 'm1' }));
  });

  it('ancien doc sans champs de négociation : markRead, texte, proposition puis acceptation OK', async () => {
    await seedConv('alice'); // écrase : forme d'origine (sans pendingMeetingPoint / agreedMeetingPoint)
    expect('pendingMeetingPoint' in (await convOf())).toBe(false);
    await assertSucceeds(updateDoc(doc(dbAs(env, 'alice'), 'conversations', CID), new FieldPath('lastReadAt', 'alice'), serverTimestamp()));
    await assertSucceeds(sendBatch(dbAs(env, 'alice'), 'alice'));
    await assertFails(accept(dbAs(env, 'alice'), 'alice', 'm1', 'driver'));
    await assertSucceeds(propose(dbAs(env, 'driver'), 'driver', 'm1'));
    await assertSucceeds(accept(dbAs(env, 'alice'), 'alice', 'm1', 'driver'));
  });
});

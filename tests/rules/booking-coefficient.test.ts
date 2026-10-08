/**
 * Security Rules — coefficient de distance (§20) : prise en charge = point de RDV convenu sinon domicile.
 * Anti-fraude : coefficient recalculé (approximation équirectangulaire) et comparé à ±0,03.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';
import { coefficientFromPickup } from '../../src/domain/pricing';
import { createEnv, dbAs, inOneDay, MJS, newBookingData, newRideData, seed, seedBooking, seedRide, seedUser } from './helpers';

let env: RulesTestEnvironment;
let DEP: Timestamp;
const CID = 'r1_alice';

// Trajet par défaut : Annemasse (46.193, 6.234) → MJS Genève ; domicile des utilisateurs ≈ départ (coef 1).
const RIDE = newRideData('driver');
const MID = { lat: 46.1987, lng: 6.1886 }; // ~ mi-chemin
const MP = { label: 'Moillesulaz, douane', location: MID, at: null };
const MID_COEF = coefficientFromPickup(MID, { departure: RIDE.departure, destination: { ...MJS, isMjs: true } });

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  DEP = inOneDay();
  for (const u of ['driver', 'alice', 'bob']) await seedUser(env, u);
  await seedRide(env, 'r1', 'driver', { departureAt: DEP });
});

it('sanity : point à mi-chemin → coefficient ~0,5', () => {
  expect(MID_COEF).toBeGreaterThan(0.4);
  expect(MID_COEF).toBeLessThan(0.6);
});

function convData(overrides: Record<string, unknown> = {}) {
  return {
    rideId: 'r1',
    driverId: 'driver',
    passengerId: 'alice',
    participantIds: ['driver', 'alice'],
    driverName: 'Driver T.',
    passengerName: 'Alice T.',
    rideLabel: 'Annemasse → MJS',
    rideDepartureAt: DEP,
    lastMessageText: null,
    lastMessageAt: Timestamp.now(),
    lastSenderId: null,
    lastMessageId: null,
    lastReadAt: { driver: null, alice: null },
    pendingMeetingPoint: null,
    agreedMeetingPoint: null,
    createdAt: Timestamp.now(),
    ...overrides,
  };
}

/** Conversation avec une proposition en attente `m1` de `proposedBy`. */
async function seedPendingProposal(proposedBy: string) {
  await seed(env, async (db) => {
    await setDoc(doc(db, 'conversations', CID), convData({ pendingMeetingPoint: { messageId: 'm1', proposedBy } }));
    await setDoc(doc(db, 'conversations', CID, 'messages', 'm1'), {
      senderId: proposedBy,
      kind: 'MEETING_POINT',
      text: '',
      meetingPoint: MP,
      refMessageId: null,
      createdAt: Timestamp.now(),
    });
  });
}

/** Acceptation telle que faite par chatService.acceptMeetingPoint, avec (ou sans) mise à jour du booking. */
function acceptWith(db: Firestore, me: string, proposedBy: string, booking: Record<string, unknown> | null) {
  const batch = writeBatch(db);
  const ackRef = doc(db, 'conversations', CID, 'messages', 'ack_m1');
  batch.set(ackRef, { senderId: me, kind: 'MEETING_POINT_ACCEPTED', text: '', meetingPoint: MP, refMessageId: 'm1', createdAt: serverTimestamp() });
  batch.update(doc(db, 'conversations', CID), {
    agreedMeetingPoint: { ...MP, messageId: 'm1', proposedBy, acceptedBy: me, agreedAt: serverTimestamp() },
    pendingMeetingPoint: null,
    lastMessageText: '✅ Point de RDV convenu : x',
    lastMessageAt: serverTimestamp(),
    lastSenderId: me,
    lastMessageId: ackRef.id,
    [`lastReadAt.${me}`]: serverTimestamp(),
  });
  if (booking) batch.update(doc(db, 'bookings', CID), booking);
  return batch.commit();
}

function requestSeat(db: Firestore, overrides: Record<string, unknown> = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'bookings', CID), newBookingData('r1', 'driver', 'alice', DEP, overrides));
  batch.update(doc(db, 'rides', 'r1'), { pendingCount: 1 });
  return batch.commit();
}

describe('création — coefficient vérifié', () => {
  it('HOME : coefficient cohérent avec le domicile accepté (avec ou sans coefficientBasis)', async () => {
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'HOME' }));
  });

  it('ancien client (sans coefficientBasis) : accepté comme HOME', async () => {
    await assertSucceeds(requestSeat(dbAs(env, 'alice')));
  });

  it('HOME : coefficient falsifié refusé', async () => {
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'HOME', coefficient: 0.5 }));
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficient: 0.9 }));
  });

  it('HOME : domicile éloigné → le coefficient doit suivre', async () => {
    await seedUser(env, 'alice', { homeAddress: { label: 'Mi-chemin', city: 'Thônex', postcode: '1226', location: MID } });
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficient: 1 }));
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), { coefficient: MID_COEF }));
  });

  it('base inconnue refusée', async () => {
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'OTHER' }));
  });

  it('MEETING_POINT sans conversation ou sans point convenu : refusé', async () => {
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'MEETING_POINT', coefficient: MID_COEF }));
    await seedPendingProposal('driver'); // proposition en attente, pas d'accord
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'MEETING_POINT', coefficient: MID_COEF }));
  });

  it('MEETING_POINT avec point convenu : coefficient depuis ce point accepté, falsifié refusé', async () => {
    await seed(env, async (db) => {
      await setDoc(
        doc(db, 'conversations', CID),
        convData({ agreedMeetingPoint: { ...MP, messageId: 'm1', proposedBy: 'driver', acceptedBy: 'alice', agreedAt: Timestamp.now() } }),
      );
    });
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'MEETING_POINT', coefficient: 1 }));
    await assertFails(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'MEETING_POINT', coefficient: MID_COEF - 0.1 }));
    await assertSucceeds(requestSeat(dbAs(env, 'alice'), { coefficientBasis: 'MEETING_POINT', coefficient: MID_COEF }));
  });
});

describe('acceptation d’un point de RDV — recalcul du coefficient', () => {
  beforeEach(async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { coefficient: 1, coefficientBasis: 'HOME' });
  });

  it('le passager accepte la proposition du conducteur et recalcule son coefficient', async () => {
    await seedPendingProposal('driver');
    await assertSucceeds(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
  });

  it('le conducteur accepte la proposition du passager et recalcule le coefficient (booking CONFIRMED)', async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { coefficient: 1, status: 'CONFIRMED' });
    await seedPendingProposal('alice');
    await assertSucceeds(acceptWith(dbAs(env, 'driver'), 'driver', 'alice', { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
  });

  it('accepter sans toucher au booking reste possible', async () => {
    await seedPendingProposal('driver');
    await assertSucceeds(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', null));
  });

  it('coefficient falsifié refusé', async () => {
    await seedPendingProposal('driver');
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: 0.1, coefficientBasis: 'MEETING_POINT' }));
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF + 0.05, coefficientBasis: 'MEETING_POINT' }));
  });

  it('base HOME ou champs supplémentaires refusés', async () => {
    await seedPendingProposal('driver');
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF, coefficientBasis: 'HOME' }));
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT', status: 'CONFIRMED' }));
  });

  it('mise à jour sans acceptation dans le même batch : refusée (même avec un accord existant)', async () => {
    await seed(env, async (db) => {
      await setDoc(
        doc(db, 'conversations', CID),
        convData({ agreedMeetingPoint: { ...MP, messageId: 'm1', proposedBy: 'driver', acceptedBy: 'alice', agreedAt: Timestamp.now() } }),
      );
    });
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'bookings', CID), { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
    await assertFails(updateDoc(doc(dbAs(env, 'driver'), 'bookings', CID), { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
  });

  it('tiers refusé', async () => {
    await seedPendingProposal('driver');
    await assertFails(updateDoc(doc(dbAs(env, 'bob'), 'bookings', CID), { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
  });

  it('trajet COMPLETED : recalcul refusé', async () => {
    await seedRide(env, 'r1', 'driver', { departureAt: DEP, status: 'COMPLETED' });
    await seedPendingProposal('driver');
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
    await assertSucceeds(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', null));
  });

  it('booking CANCELLED : recalcul refusé', async () => {
    await seedBooking(env, 'r1', 'driver', 'alice', DEP, { status: 'CANCELLED' });
    await seedPendingProposal('driver');
    await assertFails(acceptWith(dbAs(env, 'alice'), 'alice', 'driver', { coefficient: MID_COEF, coefficientBasis: 'MEETING_POINT' }));
  });
});

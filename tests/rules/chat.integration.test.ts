/**
 * Intégration du VRAI chatService (src/services/chat.ts) contre les émulateurs Auth + Firestore et les vraies rules.
 * Ignoré sans émulateur Auth (cf. services.integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore';
import { createEnv, HOME, MJS, seed } from './helpers';

const hasAuthEmulator = !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

vi.stubEnv('VITE_USE_EMULATORS', 'true');
if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  vi.stubEnv('VITE_EMULATOR_HOST', process.env.FIREBASE_AUTH_EMULATOR_HOST.split(':')[0] ?? '127.0.0.1');
}

/** Attend la première émission d'un watcher qui satisfait `pred`. */
function waitFor<T>(
  subscribe: (cb: (v: T) => void, onError: (e: unknown) => void) => () => void,
  pred: (v: T) => boolean,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let unsub: (() => void) | null = null;
    let done = false;
    const timer = setTimeout(() => {
      unsub?.();
      reject(new Error('timeout watcher'));
    }, 10_000);
    unsub = subscribe(
      (v) => {
        if (done || !pred(v)) return;
        done = true;
        clearTimeout(timer);
        queueMicrotask(() => unsub?.());
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

describe.skipIf(!hasAuthEmulator)('chatService ↔ rules (intégration)', () => {
  let env: RulesTestEnvironment;
  let s: typeof import('../../src/services');
  const pwd = 'secret-123';
  const uids: Record<string, string> = {};

  async function as(email: string) {
    await s.authService.signOut();
    await s.authService.signIn(email, pwd);
  }

  beforeAll(async () => {
    env = await createEnv();
    await env.clearFirestore();
    await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/demo-mjs-move/accounts`, {
      method: 'DELETE',
    });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'appSettings', 'global'), {
        mjsAddress: MJS,
        fuelPricePerLiterCents: 200,
        weeksPerYear: 52,
        daysPerWeek: 5,
        vacationWeeks: 6,
        extraDaysOff: 2,
        workingDaysMode: 'COMPUTED',
        workingDaysManual: 228,
        rounding: 'FIVE_CENTS',
        includeParking: true,
        includeToll: true,
        updatedAt: new Date(),
        updatedBy: 'seed',
      });
    });
    s = await import('../../src/services');
    for (const [first, email] of [
      ['Dan', 'chat.dan@mjs.test'],
      ['Alice', 'chat.alice@mjs.test'],
      ['Bob', 'chat.bob@mjs.test'],
      ['Eve', 'chat.eve@mjs.test'],
      ['Paul', 'chat.paul@mjs.test'],
    ] as const) {
      await s.authService.signUp({ firstName: first, lastName: 'Martin', email, password: pwd });
      await s.profileService.setHomeAddress(HOME);
    }
    // Validation des comptes (sauf Paul, en attente)
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const snap = await getDocs(collection(db, 'users'));
      for (const d of snap.docs) {
        const email = String(d.data().email);
        uids[email.split('@')[0]!.replace('chat.', '')] = d.id;
        if (email.startsWith('chat.paul')) continue;
        await updateDoc(d.ref, { active: true, approvedAt: Timestamp.now() });
        await updateDoc(doc(db, 'publicProfiles', d.id), { active: true });
      }
    });
  });

  afterAll(async () => {
    await s?.authService.signOut();
    await env?.cleanup();
  });

  it('ouvrir, envoyer texte + point de RDV, watch, markRead, countUnread', async () => {
    const { chatService, rideService, profileService, bookingService, countUnread, isUnread } = s;

    // Conducteur publie un trajet
    await as('chat.dan@mjs.test');
    await profileService.updateVehicle({ label: 'Clio', consumptionLPer100: 6.5, maxPassengers: 4, annualParkingCostCents: 120000 });
    const [rideId] = await rideService.publishRides({
      departure: HOME,
      destination: MJS,
      destinationIsMjs: true,
      departureDates: [new Date(Date.now() + 86_400_000)],
      seatsTotal: 3,
      tollCents: 0,
      roadDistanceKm: 12,
      distanceSource: 'ROUTING',
    });
    expect(rideId).toBeTruthy();
    // Le conducteur ne peut pas s'ouvrir une conversation "passager" sur son trajet
    await expect(chatService.openConversation(rideId!)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    // ni contacter un passager sans réservation
    await expect(chatService.openConversation(rideId!, uids.bob)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Passager : ouverture idempotente
    await as('chat.alice@mjs.test');
    const cid = await chatService.openConversation(rideId!);
    expect(cid).toBe(`${rideId}_${uids.alice}`);
    expect(await chatService.openConversation(rideId!)).toBe(cid);
    const conv = await chatService.getConversation(cid);
    expect(conv).toMatchObject({
      rideId,
      driverId: uids.dan,
      passengerId: uids.alice,
      participantIds: [uids.dan, uids.alice],
      driverName: 'Dan M.',
      passengerName: 'Alice M.',
      rideLabel: 'Annemasse → MJS',
      lastMessageText: null,
      lastSenderId: null,
    });
    expect(conv!.lastMessageAt?.getTime()).toBe(conv!.createdAt.getTime());
    expect(conv!.lastReadAt).toEqual({ [uids.dan!]: null, [uids.alice!]: null });
    expect(isUnread(conv!, uids.dan!)).toBe(false); // conversation vide jamais « non lue »

    // Boîte de réception : la conversation vide y figure
    const inbox0 = await waitFor<import('../../src/services').Conversation[]>(
      (cb, err) => chatService.watchMyConversations(cb, err),
      (items) => items.length === 1,
    );
    expect(inbox0[0]!.id).toBe(cid);

    // Validation côté service
    await expect(chatService.sendText(cid, '   ')).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(chatService.sendText(cid, 'x'.repeat(1001))).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await chatService.sendText(cid, '  Bonjour, où se retrouve-t-on ?  ');

    // Le conducteur voit 1 non lu, répond par un point de RDV
    await as('chat.dan@mjs.test');
    const inboxDriver = await waitFor<import('../../src/services').Conversation[]>(
      (cb, err) => chatService.watchMyConversations(cb, err),
      (items) => items.length === 1 && items[0]!.lastSenderId === uids.alice,
    );
    expect(inboxDriver[0]!.lastMessageText).toBe('Bonjour, où se retrouve-t-on ?');
    expect(countUnread(inboxDriver, uids.dan!)).toBe(1);
    const at = new Date(Date.now() + 86_400_000 - 600_000);
    await chatService.sendMeetingPoint(
      cid,
      { label: 'Gare d’Annemasse, parvis', location: { lat: 46.199123, lng: 6.236789 }, at },
      ' Je suis en Clio grise ',
    );
    const afterSend = await chatService.getConversation(cid);
    expect(afterSend!.lastMessageText).toBe('📍 Point de RDV proposé : Gare d’Annemasse, parvis');
    expect(afterSend!.pendingMeetingPoint).toMatchObject({ proposedBy: uids.dan });
    expect(isUnread(afterSend!, uids.dan!)).toBe(false);
    expect(afterSend!.lastReadAt[uids.dan!]).toBeInstanceOf(Date);

    // Messages en ordre chronologique
    const msgs = await waitFor<import('../../src/services').ChatMessage[]>(
      (cb, err) => chatService.watchMessages(cid, cb, err),
      (items) => items.length === 2,
    );
    expect(msgs.map((m) => m.kind)).toEqual(['TEXT', 'MEETING_POINT']);
    expect(msgs[0]!.text).toBe('Bonjour, où se retrouve-t-on ?');
    expect(msgs[1]!.meetingPoint).toEqual({
      label: 'Gare d’Annemasse, parvis',
      location: { lat: 46.199123, lng: 6.236789 },
      at,
    });
    expect(msgs[1]!.text).toBe('Je suis en Clio grise');
    const older = await chatService.loadOlderMessages(cid, msgs[1]!.createdAt);
    expect(older.map((m) => m.id)).toEqual([msgs[0]!.id]);

    // Passager : non lu puis markRead
    await as('chat.alice@mjs.test');
    const inboxP = await waitFor<import('../../src/services').Conversation[]>(
      (cb, err) => chatService.watchMyConversations(cb, err),
      (items) => items.length === 1 && items[0]!.lastSenderId === uids.dan,
    );
    expect(countUnread(inboxP, uids.alice!)).toBe(1);
    await chatService.markRead(cid);
    const read = await chatService.getConversation(cid);
    expect(countUnread([read!], uids.alice!)).toBe(0);

    // Conducteur : ouverture côté conducteur une fois que Bob a demandé une place
    await as('chat.bob@mjs.test');
    await bookingService.requestSeat(rideId!);
    await as('chat.dan@mjs.test');
    const cidBob = await chatService.openConversation(rideId!, uids.bob);
    expect(cidBob).toBe(`${rideId}_${uids.bob}`);
    expect(await chatService.openConversation(rideId!, uids.alice)).toBe(cid); // existante
    await chatService.sendText(cidBob, 'Bonjour Bob');

    // Tiers : aucun accès
    await as('chat.eve@mjs.test');
    await expect(chatService.getConversation(cid)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(chatService.sendText(cid, 'intrusion')).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(chatService.markRead(cid)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(chatService.openConversation(rideId!, uids.alice)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    const inboxEve = await waitFor<import('../../src/services').Conversation[]>(
      (cb, err) => chatService.watchMyConversations(cb, err),
      () => true,
    );
    expect(inboxEve).toEqual([]);

    // Compte en attente : refus
    await as('chat.paul@mjs.test');
    await expect(chatService.openConversation(rideId!)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Trajet annulé : un passager ne peut plus démarrer de conversation, l'existante reste accessible
    await as('chat.dan@mjs.test');
    await rideService.cancelRide(rideId!);
    await as('chat.eve@mjs.test');
    await expect(chatService.openConversation(rideId!)).rejects.toMatchObject({ code: 'RIDE_NOT_OPEN' });
    await as('chat.alice@mjs.test');
    expect(await chatService.openConversation(rideId!)).toBe(cid);
    await chatService.sendText(cid, 'Dommage, à une prochaine fois');
  });

  it('négociation du point de RDV : propose → contre-propose → accepte → getAgreedMeetingPoint', async () => {
    const { chatService, rideService, meetingPointStatus, canAcceptMeetingPoint } = s;
    await as('chat.dan@mjs.test');
    const [rideId] = await rideService.publishRides({
      departure: HOME,
      destination: MJS,
      destinationIsMjs: true,
      departureDates: [new Date(Date.now() + 2 * 86_400_000)],
      seatsTotal: 3,
      tollCents: 0,
      roadDistanceKm: 12,
      distanceSource: 'ROUTING',
    });

    // Passager : conversation neuve, aucun accord
    await as('chat.alice@mjs.test');
    const cid = await chatService.openConversation(rideId!);
    const fresh = await chatService.getConversation(cid);
    expect(fresh).toMatchObject({ pendingMeetingPoint: null, agreedMeetingPoint: null });
    expect(await chatService.getAgreedMeetingPoint(rideId!)).toBeNull();
    // Conversation inexistante / non lisible : null sans erreur
    expect(await chatService.getAgreedMeetingPoint('inexistant')).toBeNull();
    expect(await chatService.getAgreedMeetingPoint(rideId!, uids.bob)).toBeNull();

    // Alice propose
    const at = new Date(Date.now() + 2 * 86_400_000 - 600_000);
    await chatService.sendMeetingPoint(cid, { label: 'Gare d’Annemasse', location: { lat: 46.199123, lng: 6.236789 }, at }, 'Devant');
    let conv = (await chatService.getConversation(cid))!;
    const m1 = conv.pendingMeetingPoint!.messageId;
    expect(conv.pendingMeetingPoint).toEqual({ messageId: m1, proposedBy: uids.alice });
    expect(canAcceptMeetingPoint(conv, m1, uids.alice!)).toBe(false);
    await expect(chatService.acceptMeetingPoint(cid, m1)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Dan contre-propose
    await as('chat.dan@mjs.test');
    await chatService.sendMeetingPoint(cid, { label: 'Parking Migros', location: { lat: 46.2, lng: 6.24 }, at: null }, '', m1);
    conv = (await chatService.getConversation(cid))!;
    const m2 = conv.pendingMeetingPoint!.messageId;
    expect(m2).not.toBe(m1);
    expect(conv.lastMessageText).toBe('📍 Contre-proposition : Parking Migros');
    expect(meetingPointStatus(conv, m1)).toBe('SUPERSEDED');
    expect(meetingPointStatus(conv, m2)).toBe('PENDING');

    // Alice : la carte remplacée n'est plus acceptable ; accepte la contre-proposition
    await as('chat.alice@mjs.test');
    await expect(chatService.acceptMeetingPoint(cid, m1)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      message: "Cette proposition n'est plus en attente.",
    });
    await chatService.acceptMeetingPoint(cid, m2);
    conv = (await chatService.getConversation(cid))!;
    expect(conv.pendingMeetingPoint).toBeNull();
    expect(conv.lastMessageText).toBe('✅ Point de RDV convenu : Parking Migros');
    expect(conv.agreedMeetingPoint).toMatchObject({
      label: 'Parking Migros',
      location: { lat: 46.2, lng: 6.24 },
      at: null,
      messageId: m2,
      proposedBy: uids.dan,
      acceptedBy: uids.alice,
    });
    expect(conv.agreedMeetingPoint!.agreedAt).toBeInstanceOf(Date);
    expect(meetingPointStatus(conv, m2)).toBe('ACCEPTED');

    // Double acceptation
    await expect(chatService.acceptMeetingPoint(cid, m2)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Messages : ACCEPTED référant la carte, copie du lieu
    const msgs = await waitFor<import('../../src/services').ChatMessage[]>(
      (cb, err) => chatService.watchMessages(cid, cb, err),
      (items) => items.length === 3,
    );
    expect(msgs.map((m) => m.kind)).toEqual(['MEETING_POINT', 'MEETING_POINT', 'MEETING_POINT_ACCEPTED']);
    expect(msgs[0]!.refMessageId).toBeNull();
    expect(msgs[1]!.refMessageId).toBe(m1);
    expect(msgs[2]).toMatchObject({ refMessageId: m2, text: '', senderId: uids.alice, meetingPoint: { label: 'Parking Migros', at: null } });

    // Épinglage : passager (défaut = moi) et conducteur (passengerId)
    expect(await chatService.getAgreedMeetingPoint(rideId!)).toMatchObject({ messageId: m2, label: 'Parking Migros' });
    await as('chat.dan@mjs.test');
    expect(await chatService.getAgreedMeetingPoint(rideId!, uids.alice)).toMatchObject({ messageId: m2 });
    await as('chat.eve@mjs.test');
    expect(await chatService.getAgreedMeetingPoint(rideId!, uids.alice)).toBeNull();
  });

  it('§20 coefficient : domicile → ~1 ; point de RDV à mi-chemin accepté → ~0,5 ; parts finales divisées d’autant', async () => {
    const { chatService, rideService, bookingService } = s;
    const MID = { lat: 46.1987, lng: 6.1886 }; // entre Annemasse (départ = domicile de tous) et MJS Genève
    const mid = { label: 'Moillesulaz, douane', location: MID, at: null };

    await as('chat.dan@mjs.test');
    const [rideId] = await rideService.publishRides({
      departure: HOME,
      destination: MJS,
      destinationIsMjs: true,
      departureDates: [new Date(Date.now() + 3 * 86_400_000)],
      seatsTotal: 3,
      tollCents: 0,
      roadDistanceKm: 12,
      distanceSource: 'ROUTING',
    });
    const bookingsOf = async () => {
      await as('chat.dan@mjs.test');
      const list = await bookingService.listBookingsForRide(rideId!);
      return Object.fromEntries(list.map((b) => [b.passengerId, b]));
    };

    // Eve : demande depuis son domicile (= départ) → coefficient 1, base HOME.
    await as('chat.eve@mjs.test');
    await bookingService.requestSeat(rideId!);
    let b = await bookingsOf();
    expect(b[uids.eve!]).toMatchObject({ coefficient: 1, coefficientBasis: 'HOME' });

    // Le conducteur propose un point à mi-chemin, Eve (passagère) accepte → coefficient recalculé.
    const cidEve = await chatService.openConversation(rideId!, uids.eve);
    await chatService.sendMeetingPoint(cidEve, mid);
    const mEve = (await chatService.getConversation(cidEve))!.pendingMeetingPoint!.messageId;
    await as('chat.eve@mjs.test');
    await chatService.acceptMeetingPoint(cidEve, mEve);
    b = await bookingsOf();
    expect(b[uids.eve!]!.coefficientBasis).toBe('MEETING_POINT');
    expect(b[uids.eve!]!.coefficient).toBeGreaterThan(0.45);
    expect(b[uids.eve!]!.coefficient).toBeLessThan(0.55);
    const midCoef = b[uids.eve!]!.coefficient;

    // Bob : demande (coef 1), propose le point à mi-chemin, le CONDUCTEUR accepte → recalcul aussi.
    await as('chat.bob@mjs.test');
    await bookingService.requestSeat(rideId!);
    const cidBob = await chatService.openConversation(rideId!);
    await chatService.sendMeetingPoint(cidBob, mid);
    const mBob = (await chatService.getConversation(cidBob))!.pendingMeetingPoint!.messageId;
    await as('chat.dan@mjs.test');
    await chatService.acceptMeetingPoint(cidBob, mBob);
    b = await bookingsOf();
    expect(b[uids.bob!]).toMatchObject({ coefficient: midCoef, coefficientBasis: 'MEETING_POINT' });

    // Alice : point convenu AVANT sa demande → la demande part directement du point de RDV.
    await as('chat.alice@mjs.test');
    const cidAlice = await chatService.openConversation(rideId!);
    await as('chat.dan@mjs.test');
    await chatService.sendMeetingPoint(cidAlice, mid);
    const mAlice = (await chatService.getConversation(cidAlice))!.pendingMeetingPoint!.messageId;
    await as('chat.alice@mjs.test');
    await chatService.acceptMeetingPoint(cidAlice, mAlice);
    await bookingService.requestSeat(rideId!);
    // Recherche : le coefficient de la demande fait foi.
    const found = await rideService.searchRides({
      fromDate: new Date(Date.now() + 2 * 86_400_000),
      toDate: new Date(Date.now() + 4 * 86_400_000),
      destinationIsMjsOnly: false,
    });
    expect(found.find((r) => r.ride.id === rideId)?.coefficient).toBe(midCoef);
    b = await bookingsOf();
    expect(b[uids.alice!]).toMatchObject({ coefficient: midCoef, coefficientBasis: 'MEETING_POINT' });

    // Confirmation des 3 puis clôture : parts = coût / 3 × coefficient.
    for (const p of [uids.eve!, uids.bob!, uids.alice!]) await bookingService.acceptBooking(`${rideId}_${p}`);
    await rideService.completeRide(rideId!);
    const ride = (await rideService.getRide(rideId!))!;
    const total = ride.snapshot.calculatedTripCostCents;
    const full = (total / 3) * midCoef;
    for (const p of [uids.eve!, uids.bob!, uids.alice!]) {
      const share = ride.finalShares![`${rideId}_${p}`]!;
      expect(Math.abs(share - full)).toBeLessThanOrEqual(3); // arrondi FIVE_CENTS
      expect(share).toBeLessThan(total / 3 - 10);
    }

    // Trajet clôturé : une nouvelle acceptation ne touche plus au booking.
    await chatService.sendMeetingPoint(cidAlice, { ...mid, location: HOME.location, label: 'Domicile' });
    const mLate = (await chatService.getConversation(cidAlice))!.pendingMeetingPoint!.messageId;
    await as('chat.alice@mjs.test');
    await chatService.acceptMeetingPoint(cidAlice, mLate);
    b = await bookingsOf();
    expect(b[uids.alice!]!.coefficient).toBe(midCoef);
  });
});

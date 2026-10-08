import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { createEnv, dbAnon, dbAs, HOME, MJS, seed, seedUser, userData } from './helpers';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const newUser = (uid: string, overrides: Record<string, unknown> = {}) => ({
  firstName: 'Alice',
  lastName: 'Martin',
  email: `${uid}@mjs.test`,
  phone: null,
  homeAddress: null,
  role: 'USER',
  active: false,
  approvedAt: null,
  vehicle: { label: null, consumptionLPer100: null, maxPassengers: null, annualParkingCostCents: null },
  lastTollCents: null,
  createdAt: serverTimestamp(),
  ...overrides,
});
const newProfile = { firstName: 'Alice', lastName: 'Martin', initials: 'AM', city: '', vehicleLabel: null, active: false };

describe('users / publicProfiles', () => {
  it("l'inscription crée users + publicProfiles dans un batch", async () => {
    const db = dbAs(env, 'alice');
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', 'alice'), newUser('alice'));
    batch.set(doc(db, 'publicProfiles', 'alice'), newProfile);
    await assertSucceeds(batch.commit());
  });

  it("refuse la création d'un compte ADMIN, déjà actif, ou pour un autre uid", async () => {
    const db = dbAs(env, 'alice');
    await assertFails(setDoc(doc(db, 'users', 'alice'), newUser('alice', { role: 'ADMIN' })));
    await assertFails(setDoc(doc(db, 'users', 'alice'), newUser('alice', { active: true })));
    await assertFails(setDoc(doc(db, 'publicProfiles', 'alice'), { ...newProfile, active: true }));
    await assertFails(setDoc(doc(db, 'users', 'bob'), newUser('bob')));
    await assertFails(setDoc(doc(db, 'users', 'alice'), newUser('alice', { email: 'autre@mjs.test' })));
  });

  it('données privées : propriétaire ou ADMIN uniquement, pas de listing', async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'bob');
    await seedUser(env, 'admin', { role: 'ADMIN' });
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'users', 'alice')));
    await assertFails(getDoc(doc(dbAs(env, 'bob'), 'users', 'alice')));
    await assertFails(getDocs(collection(dbAs(env, 'bob'), 'users')));
    await assertFails(getDoc(doc(dbAnon(env), 'users', 'alice')));
    await assertSucceeds(getDoc(doc(dbAs(env, 'admin'), 'users', 'alice')));
    await assertSucceeds(getDocs(collection(dbAs(env, 'admin'), 'users')));
  });

  it('un utilisateur ne peut changer ni son rôle ni son statut', async () => {
    await seedUser(env, 'alice');
    const db = dbAs(env, 'alice');
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { role: 'ADMIN' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { active: false }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { email: 'x@mjs.test' }));
    await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { phone: '0600000000', homeAddress: HOME }));
    await assertFails(updateDoc(doc(db, 'publicProfiles', 'alice'), { active: false }));
    await assertSucceeds(updateDoc(doc(db, 'publicProfiles', 'alice'), { city: 'Annemasse' }));
  });

  it("l'ADMIN peut activer/désactiver et changer le rôle, rien d'autre", async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'admin', { role: 'ADMIN' });
    const db = dbAs(env, 'admin');
    await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { active: false }));
    await assertSucceeds(updateDoc(doc(db, 'publicProfiles', 'alice'), { active: false }));
    await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { role: 'ADMIN' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { firstName: 'Eve' }));
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'users', 'admin'), { active: false }));
  });

  it('profils publics : lisibles par un utilisateur actif seulement', async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'bob');
    await seedUser(env, 'zed', { active: false });
    await assertSucceeds(getDoc(doc(dbAs(env, 'bob'), 'publicProfiles', 'alice')));
    await assertFails(getDoc(doc(dbAnon(env), 'publicProfiles', 'alice')));
    await assertFails(getDoc(doc(dbAs(env, 'zed'), 'publicProfiles', 'alice')));
    await assertFails(getDocs(collection(dbAs(env, 'bob'), 'publicProfiles')));
  });

  it('compte en attente (inactif) : lit/édite son seul profil, ne peut pas s’activer, ne lit rien d’autre', async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'pending', { active: false });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'rides', 'r1'), { driverId: 'alice', status: 'OPEN' });
      await setDoc(doc(db, 'appSettings', 'global'), { ...settings, updatedAt: new Date(), updatedBy: 'seed' });
    });
    const db = dbAs(env, 'pending');
    await assertSucceeds(getDoc(doc(db, 'users', 'pending')));
    await assertSucceeds(getDoc(doc(db, 'publicProfiles', 'pending')));
    await assertSucceeds(updateDoc(doc(db, 'users', 'pending'), { homeAddress: HOME, phone: '0600000000' }));
    await assertSucceeds(updateDoc(doc(db, 'publicProfiles', 'pending'), { city: 'Annemasse' }));
    await assertFails(updateDoc(doc(db, 'users', 'pending'), { active: true }));
    await assertFails(updateDoc(doc(db, 'publicProfiles', 'pending'), { active: true }));
    await assertFails(getDoc(doc(db, 'rides', 'r1')));
    await assertFails(getDocs(collection(db, 'rides')));
    await assertFails(getDoc(doc(db, 'publicProfiles', 'alice')));
    await assertFails(getDoc(doc(db, 'appSettings', 'global')));
    await assertFails(getDocs(query(collection(db, 'payments'), where('passengerId', '==', 'pending'))));
    await assertFails(getDocs(query(collection(db, 'bookings'), where('passengerId', '==', 'pending'))));
  });

  it("l'ADMIN valide l'inscription → accès ouvert ; un ADMIN désactivé n'est plus admin", async () => {
    await seedUser(env, 'pending', { active: false });
    await seedUser(env, 'admin', { role: 'ADMIN' });
    await seedUser(env, 'oldadmin', { role: 'ADMIN', active: false });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'rides', 'r1'), { driverId: 'admin', status: 'OPEN' });
    });
    await assertFails(updateDoc(doc(dbAs(env, 'oldadmin'), 'users', 'pending'), { active: true }));
    await assertFails(getDocs(query(collection(dbAs(env, 'oldadmin'), 'users'), where('active', '==', false))));
    await assertSucceeds(getDocs(query(collection(dbAs(env, 'admin'), 'users'), where('active', '==', false))));
    const adb = dbAs(env, 'admin');
    const batch = writeBatch(adb);
    batch.update(doc(adb, 'users', 'pending'), { active: true });
    batch.update(doc(adb, 'publicProfiles', 'pending'), { active: true });
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(dbAs(env, 'pending'), 'rides', 'r1')));
  });

  it('approvedAt : null obligatoire à la création, jamais modifiable par le propriétaire', async () => {
    const db = dbAs(env, 'alice');
    const { approvedAt: _omit, ...withoutApprovedAt } = newUser('alice');
    await assertFails(setDoc(doc(db, 'users', 'alice'), withoutApprovedAt));
    await assertFails(setDoc(doc(db, 'users', 'alice'), newUser('alice', { approvedAt: serverTimestamp() })));
    await assertSucceeds(setDoc(doc(db, 'users', 'alice'), newUser('alice')));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { approvedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { approvedAt: serverTimestamp(), active: true }));
    // Un utilisateur actif (non admin) ne peut pas non plus toucher approvedAt (le sien ou celui d'un autre).
    await seedUser(env, 'bob');
    await seedUser(env, 'pending', { active: false });
    await assertFails(updateDoc(doc(dbAs(env, 'bob'), 'users', 'bob'), { approvedAt: null }));
    await assertFails(updateDoc(doc(dbAs(env, 'bob'), 'users', 'pending'), { approvedAt: serverTimestamp(), active: true }));
  });

  it("approvedAt : l'ADMIN le pose une seule fois, à l'activation, à l'heure serveur", async () => {
    await seedUser(env, 'admin', { role: 'ADMIN' });
    await seedUser(env, 'pending', { active: false });
    await seedUser(env, 'disabled', { active: false, approvedAt: Timestamp.fromMillis(Date.now() - 86_400_000) });
    const adb = dbAs(env, 'admin');
    // Désactivation avec approvedAt, ou date arbitraire : refusées
    await assertFails(updateDoc(doc(adb, 'users', 'pending'), { approvedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adb, 'users', 'pending'), { active: true, approvedAt: Timestamp.fromMillis(0) }));
    // Première validation
    await assertSucceeds(updateDoc(doc(adb, 'users', 'pending'), { active: true, approvedAt: serverTimestamp() }));
    // Déjà validé : ni écrasement ni remise à null
    await assertFails(updateDoc(doc(adb, 'users', 'pending'), { approvedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adb, 'users', 'pending'), { active: false, approvedAt: null }));
    await assertFails(updateDoc(doc(adb, 'users', 'disabled'), { active: true, approvedAt: serverTimestamp() }));
    // Réactivation d'un compte désactivé : active seul
    await assertSucceeds(updateDoc(doc(adb, 'users', 'disabled'), { active: true }));
    // Compte ancien sans champ approvedAt : l'ADMIN peut le poser à l'activation
    await seed(env, async (db) => {
      const { approvedAt: _omit, ...legacy } = userData('legacy', { active: false });
      await setDoc(doc(db, 'users', 'legacy'), legacy);
    });
    await assertSucceeds(updateDoc(doc(adb, 'users', 'legacy'), { active: true, approvedAt: serverTimestamp() }));
  });

  it('en attente (approvedAt == null) vs désactivé (approvedAt posé) : requêtes ADMIN', async () => {
    await seedUser(env, 'admin', { role: 'ADMIN' });
    await seedUser(env, 'active1');
    await seedUser(env, 'pending', { active: false });
    await seedUser(env, 'disabled', { active: false, approvedAt: Timestamp.now() });
    const q = query(collection(dbAs(env, 'admin'), 'users'), where('active', '==', false), where('approvedAt', '==', null));
    const snap = await assertSucceeds(getDocs(q));
    expect(snap.docs.map((d) => d.id)).toEqual(['pending']);
    // Un non-admin ne peut pas lister
    await assertFails(
      getDocs(query(collection(dbAs(env, 'active1'), 'users'), where('active', '==', false), where('approvedAt', '==', null))),
    );
  });

  it('suppression interdite', async () => {
    await seedUser(env, 'alice');
    await assertFails(deleteDoc(doc(dbAs(env, 'alice'), 'users', 'alice')));
    await assertFails(deleteDoc(doc(dbAs(env, 'alice'), 'publicProfiles', 'alice')));
  });
});

const settings = {
  mjsAddress: MJS,
  fuelPricePerLiterCents: 200,
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'COMPUTED',
  workingDaysManual: 228,
  rounding: 'CENT',
  includeParking: true,
  includeToll: true,
};

describe('appSettings', () => {
  beforeEach(async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'admin', { role: 'ADMIN' });
    await seed(env, async (db) => {
      await setDoc(doc(db, 'appSettings', 'global'), { ...settings, updatedAt: new Date(), updatedBy: 'seed' });
    });
  });

  it('lecture par tout utilisateur actif, pas anonyme', async () => {
    await assertSucceeds(getDoc(doc(dbAs(env, 'alice'), 'appSettings', 'global')));
    await assertFails(getDoc(doc(dbAnon(env), 'appSettings', 'global')));
  });

  it('écriture réservée ADMIN avec updatedBy/updatedAt', async () => {
    const patch = { fuelPricePerLiterCents: 189, updatedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(dbAs(env, 'alice'), 'appSettings', 'global'), { ...patch, updatedBy: 'alice' }));
    await assertSucceeds(updateDoc(doc(dbAs(env, 'admin'), 'appSettings', 'global'), { ...patch, updatedBy: 'admin' }));
    await assertFails(updateDoc(doc(dbAs(env, 'admin'), 'appSettings', 'global'), { ...patch, updatedBy: 'alice' }));
    await assertFails(
      updateDoc(doc(dbAs(env, 'admin'), 'appSettings', 'global'), {
        rounding: 'TWO_CENTS',
        updatedAt: serverTimestamp(),
        updatedBy: 'admin',
      }),
    );
  });

  it('accepte chaque règle d’arrondi connue, dont FIVE_CENTS (0.05 CHF)', async () => {
    for (const rounding of ['FIVE_CENTS', 'TEN_CENTS', 'FIFTY_CENTS', 'CENT']) {
      await assertSucceeds(
        updateDoc(doc(dbAs(env, 'admin'), 'appSettings', 'global'), { rounding, updatedAt: serverTimestamp(), updatedBy: 'admin' }),
      );
    }
  });
});

describe('auditLogs (append-only)', () => {
  beforeEach(async () => {
    await seedUser(env, 'alice');
    await seedUser(env, 'admin', { role: 'ADMIN' });
  });

  const entry = (actorId: string) => ({
    action: 'BOOKING_ACCEPTED',
    actorId,
    targetId: 'r1_bob',
    details: { rideId: 'r1' },
    createdAt: serverTimestamp(),
  });

  it("création par l'acteur lui-même uniquement", async () => {
    await assertSucceeds(addDoc(collection(dbAs(env, 'alice'), 'auditLogs'), entry('alice')));
    await assertFails(addDoc(collection(dbAs(env, 'alice'), 'auditLogs'), entry('bob')));
    await assertFails(addDoc(collection(dbAnon(env), 'auditLogs'), entry('alice')));
  });

  it('lecture ADMIN, jamais de modification ni suppression', async () => {
    await seed(env, async (db) => {
      await setDoc(doc(db, 'auditLogs', 'l1'), { ...entry('alice'), createdAt: new Date() });
    });
    await assertFails(getDoc(doc(dbAs(env, 'alice'), 'auditLogs', 'l1')));
    await assertSucceeds(getDoc(doc(dbAs(env, 'admin'), 'auditLogs', 'l1')));
    await assertFails(updateDoc(doc(dbAs(env, 'admin'), 'auditLogs', 'l1'), { targetId: 'x' }));
    await assertFails(deleteDoc(doc(dbAs(env, 'admin'), 'auditLogs', 'l1')));
  });
});

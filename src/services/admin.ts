/**
 * Administration (§31). Toutes les opérations sont protégées par les Security Rules (role ADMIN).
 *
 * Dashboard : uniquement des requêtes d'agrégation (`count` / `sum`), aucune lecture massive.
 * - users          : nombre total de comptes.
 * - activeDrivers  : comptes actifs ayant renseigné une consommation véhicule (> 0) — "conducteurs potentiels actifs".
 * - openRides      : trajets OPEN dont le départ est à venir.
 * - bookings       : réservations CONFIRMED (tous trajets confondus).
 * - fillRate       : Σ seatsTaken / Σ seatsTotal sur les trajets COMPLETED.
 * - co2SavedKg     : indicateur RSE INDICATIF = 0,12 kg CO₂/km × Σ(distance routière × passagers confirmés)
 *                    sur les trajets COMPLETED (hypothèse : chaque passager aurait fait le trajet seul
 *                    dans une voiture moyenne émettant ~120 g CO₂/km ; champ `passengerKm` écrit à la clôture).
 */
import {
  documentId,
  getAggregateFromServer,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  sum,
  Timestamp,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { appendAudit } from './audit';
import { AppError, type AdminService } from './contracts';
import {
  COL,
  colRef,
  chunk,
  docRef,
  guard,
  isCursor,
  PAGE_SIZE,
  requireUid,
  shortName,
  toAuditLog,
  toPage,
  toRide,
  toUserPrivate,
} from './internal';

/** Facteur d'émission indicatif (kg CO₂ par km et par voiture évitée). */
export const CO2_KG_PER_KM = 0.12;

/** Cache mémoire (session) des noms affichés : uid → "Prénom N.". */
const displayNameCache = new Map<string, string>();

/** Comptes jamais validés (index composite users : active, approvedAt, createdAt). */
const pendingUsersQuery = () =>
  query(colRef(COL.users), where('active', '==', false), where('approvedAt', '==', null));

export const adminService: AdminService = {
  async listUsers({ cursor }) {
    return guard(async () => {
      const c: QueryConstraint[] = [orderBy('createdAt', 'desc')];
      if (isCursor(cursor)) c.push(startAfter(cursor));
      c.push(limit(PAGE_SIZE));
      const snap = await getDocs(query(colRef(COL.users), ...c));
      return toPage(snap.docs, toUserPrivate);
    });
  },

  /** En attente = jamais validé (active == false ET approvedAt == null). Un compte désactivé n'y figure pas. */
  async listPendingUsers() {
    return guard(async () => {
      const snap = await getDocs(query(pendingUsersQuery(), orderBy('createdAt', 'asc'), limit(50)));
      return snap.docs.map(toUserPrivate);
    });
  },

  async countPendingUsers() {
    return guard(async () => {
      const agg = await getCountFromServer(pendingUsersQuery());
      return agg.data().count;
    });
  },

  /**
   * Active (validation d'inscription / réactivation) ou désactive un compte :
   * users + publicProfiles + audit USER_UPDATED, en transaction.
   * La première activation pose `approvedAt` (jamais réécrit ensuite).
   */
  async setUserActive(uid, active) {
    const me = requireUid();
    if (uid === me && !active) throw new AppError('NOT_ALLOWED', 'Vous ne pouvez pas désactiver votre propre compte.');
    await guard(() =>
      runTransaction(db, async (tx) => {
        const ref = docRef(COL.users, uid);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new AppError('UNKNOWN', 'Utilisateur introuvable.');
        const firstApproval = active && (snap.data().approvedAt ?? null) === null;
        tx.update(ref, firstApproval ? { active, approvedAt: serverTimestamp() } : { active });
        tx.update(docRef(COL.publicProfiles, uid), { active });
        appendAudit(tx, {
          action: 'USER_UPDATED',
          actorId: me,
          targetId: uid,
          details: firstApproval ? { active, approved: true } : { active },
        });
      }),
    );
  },

  /** uid → "Prénom N." via publicProfiles (lots de 30, cache mémoire). Les uid inconnus sont absents du résultat. */
  async resolveDisplayNames(uids) {
    const wanted = [...new Set(uids)].filter((u) => typeof u === 'string' && u.length > 0 && !u.includes('/'));
    const missing = wanted.filter((u) => !displayNameCache.has(u));
    if (missing.length > 0) {
      await guard(async () => {
        const snaps = await Promise.all(
          chunk(missing, 30).map((ids) => getDocs(query(colRef(COL.publicProfiles), where(documentId(), 'in', ids)))),
        );
        for (const snap of snaps) {
          for (const d of snap.docs) {
            const data = d.data();
            const first = typeof data.firstName === 'string' ? data.firstName : '';
            const last = typeof data.lastName === 'string' ? data.lastName : '';
            const name = shortName(first, last);
            if (name) displayNameCache.set(d.id, name);
          }
        }
      });
    }
    const out: Record<string, string> = {};
    for (const u of wanted) {
      const name = displayNameCache.get(u);
      if (name) out[u] = name;
    }
    return out;
  },

  async setUserRole(uid, role) {
    const me = requireUid();
    if (uid === me) throw new AppError('NOT_ALLOWED', 'Vous ne pouvez pas modifier votre propre rôle.');
    await guard(async () => {
      const batch = writeBatch(db);
      batch.update(docRef(COL.users, uid), { role });
      appendAudit(batch, { action: 'USER_UPDATED', actorId: me, targetId: uid, details: { role } });
      await batch.commit();
    });
  },

  async listRides({ status, cursor }) {
    return guard(async () => {
      const c: QueryConstraint[] = [];
      if (status) c.push(where('status', '==', status));
      c.push(orderBy('departureAt', 'desc'));
      if (isCursor(cursor)) c.push(startAfter(cursor));
      c.push(limit(PAGE_SIZE));
      const snap = await getDocs(query(colRef(COL.rides), ...c));
      return toPage(snap.docs, toRide);
    });
  },

  async dashboardStats() {
    return guard(async () => {
      const users = colRef(COL.users);
      const rides = colRef(COL.rides);
      const bookings = colRef(COL.bookings);
      const [usersCount, drivers, openRides, confirmed, completed] = await Promise.all([
        getCountFromServer(users),
        getCountFromServer(
          query(users, where('active', '==', true), where('vehicle.consumptionLPer100', '>', 0)),
        ),
        getCountFromServer(
          query(rides, where('status', '==', 'OPEN'), where('departureAt', '>=', Timestamp.now())),
        ),
        getCountFromServer(query(bookings, where('status', '==', 'CONFIRMED'))),
        getAggregateFromServer(query(rides, where('status', '==', 'COMPLETED')), {
          seatsTaken: sum('seatsTaken'),
          seatsTotal: sum('seatsTotal'),
          passengerKm: sum('passengerKm'),
        }),
      ]);
      const agg = completed.data();
      const seatsTotal = agg.seatsTotal ?? 0;
      const seatsTaken = agg.seatsTaken ?? 0;
      return {
        users: usersCount.data().count,
        activeDrivers: drivers.data().count,
        openRides: openRides.data().count,
        bookings: confirmed.data().count,
        fillRate: seatsTotal > 0 ? Math.min(1, seatsTaken / seatsTotal) : 0,
        co2SavedKg: Math.round((agg.passengerKm ?? 0) * CO2_KG_PER_KM * 10) / 10,
      };
    });
  },

  async listAuditLogs({ cursor }) {
    return guard(async () => {
      const c: QueryConstraint[] = [orderBy('createdAt', 'desc')];
      if (isCursor(cursor)) c.push(startAfter(cursor));
      c.push(limit(PAGE_SIZE));
      const snap = await getDocs(query(colRef(COL.auditLogs), ...c));
      return toPage(snap.docs, toAuditLog);
    });
  },
};

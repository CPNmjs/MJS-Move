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
  getAggregateFromServer,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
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
  docRef,
  guard,
  isCursor,
  PAGE_SIZE,
  requireUid,
  toAuditLog,
  toPage,
  toRide,
  toUserPrivate,
} from './internal';

/** Facteur d'émission indicatif (kg CO₂ par km et par voiture évitée). */
export const CO2_KG_PER_KM = 0.12;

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

  async listPendingUsers() {
    return guard(async () => {
      const snap = await getDocs(
        query(colRef(COL.users), where('active', '==', false), orderBy('createdAt', 'asc'), limit(50)),
      );
      return snap.docs.map(toUserPrivate);
    });
  },

  async countPendingUsers() {
    return guard(async () => {
      const agg = await getCountFromServer(query(colRef(COL.users), where('active', '==', false)));
      return agg.data().count;
    });
  },

  /** Active (validation d'inscription) ou désactive un compte : users + publicProfiles + audit USER_UPDATED. */
  async setUserActive(uid, active) {
    const me = requireUid();
    if (uid === me && !active) throw new AppError('NOT_ALLOWED', 'Vous ne pouvez pas désactiver votre propre compte.');
    await guard(async () => {
      const batch = writeBatch(db);
      batch.update(docRef(COL.users, uid), { active });
      batch.update(docRef(COL.publicProfiles, uid), { active });
      appendAudit(batch, { action: 'USER_UPDATED', actorId: me, targetId: uid, details: { active } });
      await batch.commit();
    });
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

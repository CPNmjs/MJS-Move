/**
 * Suivi des paiements (§25-§29) — aucun paiement réel : uniquement des statuts.
 * Seul le conducteur passe PENDING → RECEIVED / CANCELLED (protégé par les Security Rules).
 */
import {
  getAggregateFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  sum,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { appendAudit } from './audit';
import { AppError, type Page, type PaymentService, type PaymentTotals } from './contracts';
import {
  chunk,
  COL,
  colRef,
  docRef,
  guard,
  isCursor,
  PAGE_SIZE,
  requireUid,
  toPage,
  toPayment,
} from './internal';
import type { Payment, PaymentStatus } from '../domain/types';

/** 2 écritures par paiement (paiement + audit) → 200 paiements par batch (< 500 écritures). */
const PAYMENTS_PER_BATCH = 200;

async function listFor(field: 'driverId' | 'passengerId', cursor: unknown): Promise<Page<Payment>> {
  const uid = requireUid();
  return guard(async () => {
    const constraints: QueryConstraint[] = [where(field, '==', uid), orderBy('createdAt', 'desc')];
    if (isCursor(cursor)) constraints.push(startAfter(cursor));
    constraints.push(limit(PAGE_SIZE));
    const snap = await getDocs(query(colRef(COL.payments), ...constraints));
    return toPage(snap.docs, toPayment);
  });
}

async function totalsFor(field: 'driverId' | 'passengerId'): Promise<PaymentTotals> {
  const uid = requireUid();
  return guard(async () => {
    const statuses: PaymentStatus[] = ['PENDING', 'RECEIVED', 'CANCELLED'];
    const sums = await Promise.all(
      statuses.map(async (status) => {
        const agg = await getAggregateFromServer(
          query(colRef(COL.payments), where(field, '==', uid), where('status', '==', status)),
          { total: sum('amountCents') },
        );
        return agg.data().total ?? 0;
      }),
    );
    const [pendingCents = 0, receivedCents = 0, cancelledCents = 0] = sums;
    return { pendingCents, receivedCents, cancelledCents, totalCents: pendingCents + receivedCents };
  });
}

export const paymentService: PaymentService = {
  listAsDriver: ({ cursor }) => listFor('driverId', cursor),
  listAsPassenger: ({ cursor }) => listFor('passengerId', cursor),
  totalsAsDriver: () => totalsFor('driverId'),
  totalsAsPassenger: () => totalsFor('passengerId'),

  async markReceived(paymentIds) {
    const uid = requireUid();
    const ids = [...new Set(paymentIds)];
    if (ids.length === 0) return;
    await guard(async () => {
      // Lecture préalable : on ne touche qu'aux paiements PENDING du conducteur courant.
      const snaps = await Promise.all(ids.map((id) => getDoc(docRef(COL.payments, id))));
      const eligible = snaps.filter((s) => {
        if (!s.exists()) return false;
        const d = s.data();
        return d.driverId === uid && d.status === 'PENDING';
      });
      if (eligible.length === 0) {
        throw new AppError('NOT_ALLOWED', 'Aucun paiement en attente à valider.');
      }
      for (const part of chunk(eligible, PAYMENTS_PER_BATCH)) {
        const batch = writeBatch(db);
        for (const s of part) {
          batch.update(s.ref, { status: 'RECEIVED', receivedAt: serverTimestamp() });
          const d = s.data() ?? {};
          appendAudit(batch, {
            action: 'PAYMENT_RECEIVED',
            actorId: uid,
            targetId: s.id,
            details: {
              amountCents: typeof d.amountCents === 'number' ? d.amountCents : null,
              passengerId: typeof d.passengerId === 'string' ? d.passengerId : null,
            },
          });
        }
        await batch.commit();
      }
    });
  },

  async cancelPayment(paymentId) {
    const uid = requireUid();
    await guard(async () => {
      const snap = await getDoc(docRef(COL.payments, paymentId));
      if (!snap.exists()) throw new AppError('NOT_ALLOWED', 'Paiement introuvable.');
      const p = toPayment(snap);
      if (p.driverId !== uid) throw new AppError('NOT_ALLOWED', 'Seul le conducteur peut annuler ce paiement.');
      if (p.status !== 'PENDING') throw new AppError('NOT_ALLOWED', "Ce paiement n'est plus en attente.");
      const batch = writeBatch(db);
      batch.update(snap.ref, { status: 'CANCELLED', cancelledAt: serverTimestamp() });
      appendAudit(batch, {
        action: 'PAYMENT_CANCELLED',
        actorId: uid,
        targetId: paymentId,
        details: { amountCents: p.amountCents, passengerId: p.passengerId },
      });
      await batch.commit();
    });
  },
};

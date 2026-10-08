/**
 * Audit log léger (§30) — append-only. Les règles Firestore interdisent update/delete
 * et imposent `actorId == auth.uid` et `createdAt == request.time`.
 * Les écritures d'audit sont faites dans la même transaction/batch que l'action tracée.
 */
import { doc, serverTimestamp, type Transaction, type WriteBatch } from 'firebase/firestore';
import { colRef, COL } from './internal';
import type { AuditAction, AuditLog } from '../domain/types';

export interface AuditEntry {
  action: AuditAction;
  actorId: string;
  targetId: string;
  details?: AuditLog['details'];
}

function payload(entry: AuditEntry) {
  return {
    action: entry.action,
    actorId: entry.actorId,
    targetId: entry.targetId,
    details: entry.details ?? {},
    createdAt: serverTimestamp(),
  };
}

/** Ajoute une entrée d'audit à un batch ou une transaction. */
export function appendAudit(writer: WriteBatch | Transaction, entry: AuditEntry): void {
  const ref = doc(colRef(COL.auditLogs));
  // WriteBatch.set et Transaction.set ont la même forme.
  (writer as WriteBatch).set(ref, payload(entry));
}

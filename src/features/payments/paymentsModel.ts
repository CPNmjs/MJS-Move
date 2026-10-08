/**
 * Logique d'affichage des paiements (§26-§29) — fonctions pures, testées (paymentsModel.test.ts).
 * Aucune formule tarifaire ici : on ne fait qu'agréger des montants déjà figés à la clôture.
 */
import { plural } from '@/domain/format';
import type { Payment, PaymentStatus } from '@/domain/types';
import type { PaymentTotals } from '@/services';

export type PaymentPerspective = 'driver' | 'passenger';

/** Regroupement des paiements PENDING d'un même passager (validation groupée §29). */
export interface PassengerGroup {
  passengerId: string;
  passengerName: string;
  /** Paiements PENDING, du plus ancien trajet au plus récent. */
  payments: Payment[];
  totalCents: number;
}

/**
 * Regroupe les paiements PENDING par passager. Les autres statuts sont ignorés.
 * Tri : total décroissant, puis nom (fr) ; à l'intérieur : date de trajet croissante.
 */
export function groupPendingByPassenger(payments: readonly Payment[]): PassengerGroup[] {
  const groups = new Map<string, PassengerGroup>();
  const seen = new Set<string>();
  for (const p of payments) {
    if (p.status !== 'PENDING' || seen.has(p.id)) continue;
    seen.add(p.id);
    let g = groups.get(p.passengerId);
    if (!g) {
      g = { passengerId: p.passengerId, passengerName: p.passengerName, payments: [], totalCents: 0 };
      groups.set(p.passengerId, g);
    }
    g.payments.push(p);
    g.totalCents += p.amountCents;
  }
  const list = [...groups.values()];
  for (const g of list) g.payments.sort((a, b) => a.rideDate.getTime() - b.rideDate.getTime());
  return list.sort((a, b) => b.totalCents - a.totalCents || a.passengerName.localeCompare(b.passengerName, 'fr'));
}

/** Concatène une nouvelle page sans doublon (un élément déjà présent est remplacé par sa version fraîche). */
export function mergeById<T extends { id: string }>(existing: readonly T[], incoming: readonly T[]): T[] {
  const index = new Map(existing.map((p, i) => [p.id, i]));
  const out = [...existing];
  for (const p of incoming) {
    const i = index.get(p.id);
    if (i === undefined) {
      index.set(p.id, out.length);
      out.push(p);
    } else {
      out[i] = p;
    }
  }
  return out;
}

/**
 * Applique localement une transition PENDING → RECEIVED / CANCELLED (après succès du service),
 * pour éviter un rechargement complet de la liste. Les paiements non PENDING ne sont pas modifiés.
 */
export function applyStatus(
  payments: readonly Payment[],
  ids: readonly string[],
  status: Exclude<PaymentStatus, 'PENDING'>,
  at: Date,
): Payment[] {
  const target = new Set(ids);
  return payments.map((p) => {
    if (!target.has(p.id) || p.status !== 'PENDING') return p;
    return status === 'RECEIVED' ? { ...p, status, receivedAt: at } : { ...p, status, cancelledAt: at };
  });
}

/** Ids des paiements encore PENDING parmi une liste. */
export function pendingIds(payments: readonly Payment[]): string[] {
  return payments.filter((p) => p.status === 'PENDING').map((p) => p.id);
}

export interface KeyFigure {
  key: 'pending' | 'received' | 'cancelled' | 'total';
  label: string;
  cents: number;
  hint: string;
  tone: 'default' | 'brand' | 'success' | 'warning' | 'gold';
  icon: 'clock' | 'check' | 'x' | 'coins' | 'wallet';
}

/**
 * Chiffres clés affichés selon le point de vue.
 * - Conducteur (§26) : à recevoir (mis en avant) / reçu / annulé / total (= à recevoir + reçu).
 * - Passager (§28) : total dû (= en attente + réglé) / réglé / en attente.
 */
export function keyFigures(perspective: PaymentPerspective, t: PaymentTotals): KeyFigure[] {
  if (perspective === 'driver') {
    return [
      { key: 'pending', label: 'À recevoir', cents: t.pendingCents, hint: 'Paiements en attente', tone: 'brand', icon: 'clock' },
      { key: 'received', label: 'Reçu', cents: t.receivedCents, hint: 'Marqué comme reçu', tone: 'success', icon: 'check' },
      { key: 'cancelled', label: 'Annulé', cents: t.cancelledCents, hint: 'Non dû', tone: 'default', icon: 'x' },
      { key: 'total', label: 'Total', cents: t.totalCents, hint: 'À recevoir + reçu', tone: 'gold', icon: 'coins' },
    ];
  }
  return [
    { key: 'total', label: 'Total dû', cents: t.totalCents, hint: 'Réglé + en attente', tone: 'brand', icon: 'wallet' },
    { key: 'received', label: 'Réglé', cents: t.receivedCents, hint: 'Confirmé par le conducteur', tone: 'success', icon: 'check' },
    { key: 'pending', label: 'En attente', cents: t.pendingCents, hint: 'À régler au conducteur', tone: 'warning', icon: 'clock' },
  ];
}

/** Libellé « 3 trajets » / « 1 trajet ». */
export function ridesCountLabel(n: number): string {
  return `${n} ${plural(n, 'trajet', 'trajets')}`;
}

// --- Mémorisation du dernier point de vue (confort par appareil, best effort) ---

export const PERSPECTIVE_STORAGE_KEY = 'mjs-move:payments:perspective';

export function readPerspective(storage: Pick<Storage, 'getItem'> | null | undefined): PaymentPerspective | null {
  try {
    const v = storage?.getItem(PERSPECTIVE_STORAGE_KEY);
    return v === 'driver' || v === 'passenger' ? v : null;
  } catch {
    return null;
  }
}

export function writePerspective(storage: Pick<Storage, 'setItem'> | null | undefined, value: PaymentPerspective): void {
  try {
    storage?.setItem(PERSPECTIVE_STORAGE_KEY, value);
  } catch {
    /* stockage indisponible (navigation privée) : ignoré */
  }
}

/** Accès sûr à localStorage (peut lever en navigation privée / SSR). */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

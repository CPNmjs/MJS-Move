import type { ReactNode } from 'react';
import type { Payment } from '@/domain/types';
import { formatDate, formatMoney } from '@/domain/format';
import { cardClasses } from './Card';
import { Checkbox } from './Checkbox';
import { cn } from './cn';
import { StatusBadge } from './StatusBadge';
import { UserAvatar } from './UserAvatar';

export interface PaymentCardProps {
  payment: Payment;
  /**
   * `driver` : je reçois — affiche le passager (« Doit vous régler »).
   * `passenger` : je dois — affiche le conducteur (« À régler à »).
   */
  perspective: 'driver' | 'passenger';
  /** Active la case de sélection (validation groupée §29). */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
  /** Actions (boutons « Marquer reçu », « Annuler »…) affichées en pied. */
  actions?: ReactNode;
  className?: string;
}

/**
 * Carte de paiement (§25-29) : contrepartie, trajet, date, montant mis en avant, statut.
 * Aucun paiement n'a lieu dans l'app : la carte reflète un règlement fait hors application.
 */
export function PaymentCard({ payment, perspective, selectable, selected = false, onSelectedChange, actions, className }: PaymentCardProps) {
  const counterpart = perspective === 'driver' ? payment.passengerName : payment.driverName;
  const relation = perspective === 'driver' ? 'Passager' : 'Conducteur';
  const passengerPendingLabel = perspective === 'passenger' && payment.status === 'PENDING' ? 'À régler' : undefined;
  const cancelled = payment.status === 'CANCELLED';

  return (
    <article
      className={cn(
        cardClasses({ padding: 'none' }),
        'overflow-hidden transition-[border-color,box-shadow] duration-150',
        selected && 'border-ink ring-1 ring-ink',
        className,
      )}
    >
      <div className="flex items-center gap-3 p-4">
        {selectable && (
          <Checkbox
            checked={selected}
            onChange={(v) => onSelectedChange?.(v)}
            aria-label={`Sélectionner le paiement de ${counterpart} (${formatMoney(payment.amountCents)})`}
          />
        )}
        <UserAvatar name={counterpart} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.9375rem] font-medium text-ink">{counterpart}</p>
          <p className="truncate text-sm text-muted">
            <span className="sr-only">{relation} — </span>
            {payment.rideLabel} · {formatDate(payment.rideDate)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className={cn('font-display text-lg font-semibold leading-none tabular', cancelled ? 'text-faint line-through' : 'text-ink')}>
            {formatMoney(payment.amountCents)}
          </span>
          <StatusBadge kind="payment" status={payment.status} label={passengerPendingLabel} />
        </div>
      </div>
      {actions && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-canvas/60 px-4 py-2.5">{actions}</div>}
    </article>
  );
}

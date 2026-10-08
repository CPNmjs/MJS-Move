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
        '@container overflow-hidden transition-[border-color,box-shadow] duration-150',
        selected && 'border-ink ring-1 ring-ink',
        className,
      )}
    >
      {/*
        Mise en page pilotée par la largeur de la CARTE (container query) :
        - carte large (≥ 26rem) : [case] avatar | nom + trajet | montant sur une ligne ;
        - carte étroite : [case] avatar + montant/statut en haut, nom + trajet pleine largeur dessous.
        Nom et trajet en line-clamp-2 (+ title) : jamais « Julien … » / « Annemas… ».
      */}
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 p-4 @[26rem]:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="col-start-1 row-start-1 flex items-center gap-3">
          {selectable && (
            <Checkbox
              checked={selected}
              onChange={(v) => onSelectedChange?.(v)}
              aria-label={`Sélectionner le paiement de ${counterpart} (${formatMoney(payment.amountCents)})`}
            />
          )}
          <UserAvatar name={counterpart} size="md" />
        </div>
        <div className="col-span-2 row-start-2 min-w-0 @[26rem]:col-span-1 @[26rem]:col-start-2 @[26rem]:row-start-1">
          <p className="line-clamp-2 text-[0.9375rem] font-medium leading-snug text-ink [overflow-wrap:anywhere]" title={counterpart}>
            {counterpart}
          </p>
          <p className="line-clamp-2 text-sm text-muted [overflow-wrap:anywhere]" title={`${payment.rideLabel} · ${formatDate(payment.rideDate)}`}>
            <span className="sr-only">{relation} — </span>
            {payment.rideLabel} · {formatDate(payment.rideDate)}
          </p>
        </div>
        <div className="col-start-2 row-start-1 flex flex-col items-end gap-1.5 justify-self-end @[26rem]:col-start-3">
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

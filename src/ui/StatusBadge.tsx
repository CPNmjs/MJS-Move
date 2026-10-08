import type { BookingStatus, PaymentStatus, RideStatus } from '@/domain/types';
import { Badge, type BadgeTone } from './Badge';

/** Libellés FR des statuts de trajet. */
export const RIDE_STATUS_LABEL: Record<RideStatus, string> = {
  OPEN: 'Ouvert',
  COMPLETED: 'Terminé',
  CANCELLED: 'Annulé',
};

/** Libellés FR des statuts de réservation (vue passager). */
export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING: 'En attente',
  CONFIRMED: 'Confirmé',
  REJECTED: 'Refusé',
  CANCELLED: 'Annulée',
};

/** Libellés FR des statuts de paiement. */
export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'En attente',
  RECEIVED: 'Reçu',
  CANCELLED: 'Annulé',
};

const RIDE_TONE: Record<RideStatus, BadgeTone> = { OPEN: 'info', COMPLETED: 'neutral', CANCELLED: 'danger' };
const BOOKING_TONE: Record<BookingStatus, BadgeTone> = {
  PENDING: 'warning',
  CONFIRMED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
};
const PAYMENT_TONE: Record<PaymentStatus, BadgeTone> = { PENDING: 'warning', RECEIVED: 'success', CANCELLED: 'neutral' };

export type StatusBadgeProps = (
  | { kind: 'ride'; status: RideStatus }
  | { kind: 'booking'; status: BookingStatus }
  | { kind: 'payment'; status: PaymentStatus }
) & {
  /** Remplace le libellé par défaut (ex. « À régler » côté passager). */
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
};

/**
 * Badge de statut métier avec libellé FR et couleur cohérente.
 * @example <StatusBadge kind="booking" status={booking.status} />
 */
export function StatusBadge(props: StatusBadgeProps) {
  let tone: BadgeTone;
  let text: string;
  switch (props.kind) {
    case 'ride':
      tone = RIDE_TONE[props.status];
      text = RIDE_STATUS_LABEL[props.status];
      break;
    case 'booking':
      tone = BOOKING_TONE[props.status];
      text = BOOKING_STATUS_LABEL[props.status];
      break;
    case 'payment':
      tone = PAYMENT_TONE[props.status];
      text = PAYMENT_STATUS_LABEL[props.status];
      break;
  }
  return (
    <Badge tone={tone} dot size={props.size} className={props.className}>
      {props.label ?? text}
    </Badge>
  );
}

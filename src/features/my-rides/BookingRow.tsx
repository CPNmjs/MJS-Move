import type { Booking } from '@/domain/types';
import { formatMoney } from '@/domain/format';
import { Button, DistanceBadge, StatusBadge, UserAvatar } from '@/ui';
import { formatCoefficient, type ShareInfo } from './myRidesModel';

export interface BookingRowProps {
  booking: Booking;
  share: ShareInfo | null;
  /** Affiche Accepter / Refuser (demande en attente sur un trajet ouvert). */
  decidable?: boolean;
  /** Plus de place : « Accepter » désactivé. */
  full?: boolean;
  busy?: 'accept' | 'reject' | null;
  disabled?: boolean;
  onAccept?: () => void;
  onReject?: () => void;
}

/** Ligne de réservation vue par le conducteur : passager, commune, distance, coefficient, part. */
export function BookingRow({ booking, share, decidable, full, busy, disabled, onAccept, onReject }: BookingRowProps) {
  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <UserAvatar initials={booking.passengerInitials} name={booking.passengerName} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-ink">{booking.passengerName}</p>
              <p className="truncate text-sm text-muted">{booking.passengerCity}</p>
            </div>
            {share ? (
              <div className="shrink-0 text-right">
                <p className="font-display text-base font-semibold text-ink tabular">{formatMoney(share.cents)}</p>
                <p className="text-[0.6875rem] text-muted">{share.label}</p>
              </div>
            ) : (
              <StatusBadge kind="booking" status={booking.status} />
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <DistanceBadge km={booking.distanceToDepartureKm} suffix="de votre départ" />
            <span className="text-xs text-muted" title="Proportion du trajet restant jusqu’à la destination (§20)">
              Coefficient <span className="tabular font-medium text-ink-soft">{formatCoefficient(booking.coefficient)}</span>
            </span>
          </div>
          {decidable && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                variant="dark"
                size="sm"
                leftIcon="check"
                onClick={onAccept}
                loading={busy === 'accept'}
                disabled={full || disabled || busy === 'reject'}
              >
                Accepter
              </Button>
              <Button variant="secondary" size="sm" leftIcon="x" onClick={onReject} loading={busy === 'reject'} disabled={disabled || busy === 'accept'}>
                Refuser
              </Button>
              {full && <span className="text-xs text-warning-ink">Trajet complet</span>}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

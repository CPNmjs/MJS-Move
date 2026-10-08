import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { BookingStatus, Ride } from '@/domain/types';
import { formatDayLabel, formatMoney, formatTime } from '@/domain/format';
import { formatDistance } from '@/domain/geo';
import { cardClasses } from './Card';
import { cn } from './cn';
import { DistanceBadge } from './DistanceBadge';
import { Icon } from './Icon';
import { StatusBadge } from './StatusBadge';
import { UserAvatar } from './UserAvatar';

export interface RideCardProps {
  ride: Ride;
  /** Distance vol d'oiseau domicile passager → départ (km). Affiche un DistanceBadge. */
  distanceKm?: number;
  /** Participation estimée pour l'utilisateur courant (centimes). */
  estimatedShareCents?: number;
  /** Statut de MA demande sur ce trajet (vue passager) — prioritaire sur le statut du trajet. */
  bookingStatus?: BookingStatus | null;
  /**
   * Point de vue : `passenger` (défaut) met en avant le conducteur ;
   * `driver` met en avant le remplissage et les demandes en attente.
   */
  perspective?: 'passenger' | 'driver';
  /** Navigation au clic (préféré). */
  to?: string;
  /** Action au clic (si pas de `to`). */
  onClick?: () => void;
  /** Contenu additionnel en pied de carte (ex. boutons) — uniquement sans `to`/`onClick` (pas d'interactif imbriqué). */
  footer?: ReactNode;
  className?: string;
}

/**
 * Carte de trajet (§36) : conducteur, départ → destination, jour/heure, distance, places, participation, statut.
 * Rendue comme `<Link>` si `to`, `<button>` si `onClick`, sinon `<article>`.
 */
export function RideCard({
  ride,
  distanceKm,
  estimatedShareCents,
  bookingStatus,
  perspective = 'passenger',
  to,
  onClick,
  footer,
  className,
}: RideCardProps) {
  const seatsLeft = Math.max(0, ride.seatsTotal - ride.seatsTaken);
  const isDriver = perspective === 'driver';
  const destLabel = ride.destination.isMjs ? 'MJS' : ride.destination.city;

  const content = (
    <>
      <div className="flex items-start gap-3">
        {/* Heure, très lisible */}
        <div className="flex w-14 shrink-0 flex-col items-start">
          <span className="font-display text-xl font-semibold leading-none tracking-tight text-ink tabular">{formatTime(ride.departureAt)}</span>
          <span className="mt-1 text-xs text-muted">{formatDayLabel(ride.departureAt)}</span>
        </div>

        {/* Itinéraire */}
        <div className="min-w-0 flex-1">
          <div className="flex items-stretch gap-2.5">
            <div className="flex flex-col items-center py-1" aria-hidden>
              <span className="size-2 rounded-full border-2 border-ink" />
              <span className="my-0.5 w-px flex-1 bg-line-strong" />
              <span className={cn('size-2 rounded-[2px]', ride.destination.isMjs ? 'bg-brand' : 'bg-ink')} />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="truncate text-[0.9375rem] font-medium text-ink">
                <span className="sr-only">Départ : </span>
                {ride.departure.city}
              </p>
              <p className="truncate text-[0.9375rem] font-medium text-ink">
                <span className="sr-only">Destination : </span>
                {destLabel}
                {ride.destination.isMjs && <span className="ml-1.5 text-xs font-normal text-muted">{ride.destination.city}</span>}
              </p>
            </div>
          </div>
        </div>

        {/* Montant */}
        {estimatedShareCents !== undefined && (
          <div className="shrink-0 text-right">
            <p className="font-display text-lg font-semibold leading-none text-ink tabular">{formatMoney(estimatedShareCents)}</p>
            <p className="mt-1 text-[0.6875rem] text-muted">estimé</p>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
        {!isDriver && (
          <span className="flex min-w-0 items-center gap-2">
            <UserAvatar initials={ride.driverInitials} name={ride.driverName} size="xs" />
            <span className="truncate text-sm text-ink-soft">{ride.driverName}</span>
          </span>
        )}
        {distanceKm !== undefined && <DistanceBadge km={distanceKm} suffix="" />}
        <span className="inline-flex items-center gap-1 text-sm text-muted">
          <Icon name="users" size={15} />
          {isDriver ? (
            <span className="tabular">
              {ride.seatsTaken}/{ride.seatsTotal} passager{ride.seatsTotal > 1 ? 's' : ''}
            </span>
          ) : (
            <span className="tabular">
              {seatsLeft === 0 ? 'Complet' : `${seatsLeft} place${seatsLeft > 1 ? 's' : ''}`}
            </span>
          )}
        </span>
        {isDriver && ride.pendingCount > 0 && ride.status === 'OPEN' && (
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-ink">
            {ride.pendingCount} demande{ride.pendingCount > 1 ? 's' : ''}
          </span>
        )}
        {ride.recurrenceGroupId && (
          <span className="inline-flex items-center gap-1 text-xs text-muted" title="Trajet récurrent">
            <Icon name="repeat" size={14} />
            <span className="sr-only">Trajet récurrent</span>
          </span>
        )}
        <span className="ml-auto">
          {bookingStatus ? (
            <StatusBadge kind="booking" status={bookingStatus} />
          ) : ride.status !== 'OPEN' || isDriver ? (
            <StatusBadge kind="ride" status={ride.status} />
          ) : (
            <span className="text-xs text-muted">{formatDistance(ride.snapshot.roadDistanceKm)} de route</span>
          )}
        </span>
      </div>
      {footer && <div className="mt-3">{footer}</div>}
    </>
  );

  const cls = cn(cardClasses({ interactive: Boolean(to || onClick) }), 'w-full', className);
  if (to) {
    return (
      <Link to={to} className={cls}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {content}
      </button>
    );
  }
  return <article className={cls}>{content}</article>;
}

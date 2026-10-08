import type { AgreedMeetingPoint, Booking } from '@/domain/types';
import { formatMoney } from '@/domain/format';
import { Button, DistanceBadge, Icon, IconButton, StatusBadge, UserAvatar } from '@/ui';
import { buildMapLinks } from '@/features/messages/chatModel';
import { rdvSummary } from '@/features/messages/meetingPointModel';
import { coefficientMention, formatCoefficient, type ShareInfo } from './myRidesModel';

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
  /** Ouvre la messagerie avec ce passager (demande en attente ou confirmée). */
  onMessage?: () => void;
  messageBusy?: boolean;
  /** Passager confirmé : point de RDV convenu (null : à définir ; undefined : chargement). */
  meetingPoint?: AgreedMeetingPoint | null;
  showMeetingPoint?: boolean;
}

/** Ligne de réservation vue par le conducteur : passager, commune, distance, coefficient, part. */
export function BookingRow({ booking, share, decidable, full, busy, disabled, onAccept, onReject, onMessage, messageBusy, meetingPoint, showMeetingPoint }: BookingRowProps) {
  const coef = coefficientMention(booking);
  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <UserAvatar initials={booking.passengerInitials} name={booking.passengerName} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-1">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{booking.passengerName}</p>
                <p className="truncate text-sm text-muted">{booking.passengerCity}</p>
              </div>
              {onMessage && (
                <IconButton
                  icon="mail"
                  size="sm"
                  label={`Message à ${booking.passengerName}`}
                  onClick={onMessage}
                  loading={messageBusy}
                  className="-mt-1"
                />
              )}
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
            <span
              className="text-xs text-muted"
              title={`Proportion du trajet restant jusqu’à la destination (§20), ${coef.basis} — coefficient ${formatCoefficient(booking.coefficient)}`}
            >
              Coefficient <span className="tabular font-medium text-ink-soft">{coef.percent}</span> · {coef.basis}
            </span>
          </div>
          {showMeetingPoint && <MeetingPointLine point={meetingPoint} />}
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

/** Ligne « point de RDV » sous un passager confirmé : convenu (lieu, heure, lien carte) ou « À définir ». */
function MeetingPointLine({ point }: { point: AgreedMeetingPoint | null | undefined }) {
  if (point === undefined) {
    return <p className="mt-2 h-5 w-40 animate-pulse rounded bg-sunken" aria-label="Chargement du point de rendez-vous" />;
  }
  if (!point) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
        <Icon name="map-pin" size={14} /> Point de RDV : <span className="font-medium text-ink-soft">À définir</span>
      </p>
    );
  }
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 font-medium text-success-ink">
        <Icon name="map-pin" size={14} className="shrink-0" />
        <span className="min-w-0 break-words">{rdvSummary(point)}</span>
      </span>
      <a
        className="text-xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink"
        href={buildMapLinks(point.location, point.label).google}
        target="_blank"
        rel="noopener noreferrer"
      >
        Carte
      </a>
    </p>
  );
}
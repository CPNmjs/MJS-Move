import { formatDayLabel, formatTime } from '@/domain/format';
import type { AgreedMeetingPoint } from '@/services';
import { Button, Card, Icon, Skeleton } from '@/ui';
import { MapLinksRow } from './MessageBubble';

export interface RideMeetingPointCardProps {
  /** undefined : chargement ; null : aucun point convenu. */
  point: AgreedMeetingPoint | null | undefined;
  /** Interlocuteur (« avec Jean D. »). */
  withName: string;
  onDiscuss: () => void;
  discussBusy?: boolean;
  disabled?: boolean;
}

/** Fiche trajet (passager) : point de rendez-vous convenu épinglé, ou invitation à en proposer un. */
export function RideMeetingPointCard({ point, withName, onDiscuss, discussBusy, disabled }: RideMeetingPointCardProps) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
        <Icon name="map-pin" size={18} className="text-muted" />
        Point de rendez-vous
      </h2>
      {point === undefined ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : point ? (
        <>
          <div className="rounded-[12px] border border-success/25 bg-success-soft px-3.5 py-3 text-success-ink">
            <p className="text-xs font-medium">✅ Convenu avec {withName}</p>
            <p className="mt-1 font-semibold leading-snug">
              <span aria-hidden>📍 </span>
              {point.label}
            </p>
            {point.at && (
              <p className="mt-0.5 flex items-center gap-1.5 text-sm tabular">
                <Icon name="clock" size={15} />
                {formatDayLabel(point.at)} à {formatTime(point.at)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <MapLinksRow point={point} compact />
          </div>
          <Button variant="secondary" fullWidth leftIcon="mail" loading={discussBusy} disabled={disabled} onClick={onDiscuss}>
            Discuter
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">Aucun point convenu pour l’instant. Convenez d’un lieu précis avec {withName}.</p>
          <Button variant="secondary" fullWidth leftIcon="map-pin" loading={discussBusy} disabled={disabled} onClick={onDiscuss}>
            Proposer un point de RDV
          </Button>
        </>
      )}
    </Card>
  );
}

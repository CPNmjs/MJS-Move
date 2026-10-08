import { formatDayLabel, formatTime } from '@/domain/format';
import { Badge, Button, cn, Icon, useToast, type BadgeTone } from '@/ui';
import type { ChatMessage, Conversation } from '@/services';
import { buildMapLinks, mapPlatform, meetingPointClipboardText, type DisplayMessage } from './chatModel';
import { acceptedLineText, meetingPointCardView, type CardTone, type MeetingPointCardView } from './meetingPointModel';

const linkCls =
  'inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line-strong bg-surface px-3 text-sm font-medium text-ink shadow-card transition-colors hover:bg-sunken/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const HEADER_TONE: Record<CardTone, string> = {
  pending: 'bg-gold-soft text-gold-ink',
  success: 'bg-success-soft text-success-ink',
  muted: 'bg-sunken text-muted',
  neutral: 'bg-gold-soft text-gold-ink',
};
const BADGE_TONE: Record<CardTone, BadgeTone> = { pending: 'warning', success: 'success', muted: 'neutral', neutral: 'neutral' };

/** Liens carte (Plans / app / Google Maps / OSM) d'un point — partagés par la carte et le bandeau épinglé. */
export function MapLinksRow({ point, compact = false }: { point: Pick<NonNullable<ChatMessage['meetingPoint']>, 'label' | 'location'>; compact?: boolean }) {
  const links = buildMapLinks(point.location, point.label);
  const platform = typeof navigator === 'undefined' ? 'other' : mapPlatform(navigator.userAgent);
  const cls = cn(linkCls, compact && 'h-8 px-2.5 text-xs');
  return (
    <>
      {platform === 'apple' && (
        <a className={cls} href={links.apple} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={15} /> Ouvrir dans Plans
        </a>
      )}
      {platform === 'android' && (
        <a className={cls} href={links.geo}>
          <Icon name="external" size={15} /> Ouvrir dans une app
        </a>
      )}
      <a className={cls} href={links.google} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size={15} /> Google Maps
      </a>
      <a className={cls} href={links.osm} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size={15} /> OpenStreetMap
      </a>
    </>
  );
}

/**
 * Carte « point de rendez-vous » : statut de la négociation (en attente / convenu / remplacée),
 * lieu, heure, note, liens carte, copie de l'adresse, et actions Accepter / Proposer un autre lieu.
 */
export function MeetingPointCard({
  point,
  note,
  mine,
  view,
  accepting = false,
  actionsDisabled = false,
  onAccept,
  onCounter,
}: {
  point: NonNullable<ChatMessage['meetingPoint']>;
  note: string;
  mine: boolean;
  view: MeetingPointCardView;
  accepting?: boolean;
  actionsDisabled?: boolean;
  onAccept?: () => void;
  onCounter?: () => void;
}) {
  const toast = useToast();
  const muted = view.tone === 'muted';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(meetingPointClipboardText(point));
      toast.success('Adresse copiée');
    } catch {
      toast.error('Copie impossible', 'Votre navigateur n’autorise pas l’accès au presse-papiers.');
    }
  };

  return (
    <div
      className={cn(
        'w-full max-w-[22rem] overflow-hidden rounded-[16px] border bg-surface shadow-card',
        view.tone === 'success' ? 'border-success/40' : mine ? 'border-ink/20' : 'border-line',
        muted && 'bg-surface/70 shadow-none',
      )}
    >
      <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3.5 py-2 text-xs font-medium', HEADER_TONE[view.tone])}>
        <Icon name={view.tone === 'success' ? 'check' : 'map-pin'} size={15} />
        <span className="min-w-0 flex-1">{view.heading}</span>
        {view.badge && (
          <Badge tone={BADGE_TONE[view.tone]} className="shrink-0 ring-1 ring-inset ring-current/25">
            {view.badge}
          </Badge>
        )}
      </div>
      <div className={cn('flex flex-col gap-2 px-3.5 py-3', muted && 'opacity-70')}>
        <p className={cn('text-[0.9375rem] font-semibold leading-snug text-ink', muted && 'line-through decoration-ink/30')}>
          <span aria-hidden>📍 </span>
          {point.label}
        </p>
        {point.at && (
          <p className="flex items-center gap-1.5 text-sm text-ink-soft">
            <Icon name="clock" size={15} className="text-muted" />
            <span className="tabular">
              {formatDayLabel(point.at)} à {formatTime(point.at)}
            </span>
          </p>
        )}
        {note && <p className="whitespace-pre-wrap break-words text-sm text-ink-soft">{note}</p>}
        <div className="mt-1 flex flex-wrap gap-2">
          <MapLinksRow point={point} />
          {/* Pas d'icône « copier » dans @/ui : bouton texte seul (le crayon suggérait une édition). */}
          <Button variant="ghost" size="sm" onClick={() => void copy()}>
            Copier l’adresse
          </Button>
        </div>
      </div>
      {(view.canAccept || (view.canCounter && onCounter)) && (
        <div className="flex flex-wrap gap-2 border-t border-line bg-sunken/40 px-3.5 py-3">
          {view.canAccept && onAccept && (
            <Button variant="dark" size="sm" leftIcon="check" loading={accepting} disabled={actionsDisabled} onClick={onAccept}>
              Accepter
            </Button>
          )}
          {view.canCounter && onCounter && (
            <Button variant="secondary" size="sm" leftIcon="map-pin" disabled={actionsDisabled || accepting} onClick={onCounter}>
              Proposer un autre lieu
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export interface MessageBubbleProps {
  message: DisplayMessage;
  mine: boolean;
  /** Nom de l'autre participant (pour les libellés accessibles). */
  otherName: string;
  /** Premier message d'une série du même auteur (espacement). */
  first: boolean;
  /** Utilisateur courant et état de négociation de la conversation (statut des cartes de RDV). */
  myId: string;
  negotiation: Pick<Conversation, 'pendingMeetingPoint' | 'agreedMeetingPoint'>;
  /** Acceptation en cours de cette carte. */
  accepting?: boolean;
  /** Actions de RDV indisponibles (hors ligne, autre acceptation en cours). */
  actionsDisabled?: boolean;
  onAccept?: (messageId: string) => void;
  onCounter?: (message: ChatMessage) => void;
  onRetry?: () => void;
  onDiscard?: () => void;
}

/** Bulle de message : à droite (anthracite) pour moi, à gauche (surface) pour l'interlocuteur. */
export function MessageBubble({
  message,
  mine,
  otherName,
  first,
  myId,
  negotiation,
  accepting,
  actionsDisabled,
  onAccept,
  onCounter,
  onRetry,
  onDiscard,
}: MessageBubbleProps) {
  const time = formatTime(message.createdAt);
  const who = mine ? 'Vous' : otherName;

  if (message.kind === 'MEETING_POINT_ACCEPTED') {
    return (
      <li id={`msg-${message.id}`} className="mt-3 flex justify-center px-2">
        <p className="max-w-[92%] rounded-full border border-success/25 bg-success-soft px-3.5 py-1.5 text-center text-xs font-medium text-success-ink">
          {acceptedLineText(message, myId, otherName)}
          <span className="ml-1.5 font-normal opacity-80 tabular">· {time}</span>
        </p>
      </li>
    );
  }

  return (
    <li id={`msg-${message.id}`} className={cn('flex scroll-mt-16 flex-col', mine ? 'items-end' : 'items-start', first ? 'mt-3' : 'mt-1')}>
      <span className="sr-only">{who}, {time} :</span>
      {message.kind === 'MEETING_POINT' && message.meetingPoint ? (
        <MeetingPointCard
          point={message.meetingPoint}
          note={message.text}
          mine={mine}
          view={meetingPointCardView(negotiation, message, myId, otherName)}
          accepting={accepting}
          actionsDisabled={actionsDisabled}
          onAccept={onAccept ? () => onAccept(message.id) : undefined}
          onCounter={onCounter ? () => onCounter(message) : undefined}
        />
      ) : (
        <p
          className={cn(
            'max-w-[85%] whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-[0.9375rem] leading-snug sm:max-w-[70%]',
            mine ? 'rounded-br-[6px]' : 'rounded-bl-[6px] border border-line bg-surface text-ink',
            mine && (message.local === 'failed' ? 'bg-danger-soft text-danger-ink' : 'bg-ink text-white'),
            message.local === 'sending' && 'opacity-70',
          )}
        >
          {message.text}
        </p>
      )}
      <span className="mt-0.5 flex items-center gap-2 px-1 text-[0.6875rem] text-muted tabular" aria-hidden={message.local ? undefined : true}>
        {message.local === 'sending' ? (
          <>Envoi…</>
        ) : message.local === 'failed' ? (
          <span className="flex items-center gap-2 text-danger-ink">
            <Icon name="alert" size={13} /> Non envoyé
            {onRetry && (
              <button type="button" className="font-semibold underline underline-offset-2" onClick={onRetry}>
                Réessayer
              </button>
            )}
            {onDiscard && (
              <button type="button" className="underline underline-offset-2" onClick={onDiscard}>
                Retirer
              </button>
            )}
          </span>
        ) : (
          time
        )}
      </span>
    </li>
  );
}

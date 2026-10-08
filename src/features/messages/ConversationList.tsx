import { Link } from 'react-router-dom';
import { isUnread } from '@/services';
import { Button, ButtonLink, cn, EmptyState, SkeletonList, UserAvatar } from '@/ui';
import { chatLoadErrorMessage, formatRelativeTime, interlocutorOf, previewOf, rideSummary } from './chatModel';
import { useConversations } from './conversationsContext';
import { useNow } from './hooks';

/** Boîte de réception temps réel (liste des conversations). */
export function ConversationList({ myId, activeId }: { myId: string; activeId?: string }) {
  const { items, loading, error, retry } = useConversations();
  const now = useNow();

  if (loading) return <SkeletonList count={4} />;
  if (error && items.length === 0) {
    return (
      <EmptyState
        icon="alert"
        title="Messagerie indisponible"
        description={chatLoadErrorMessage(error, 'vos conversations')}
        action={
          <Button variant="secondary" leftIcon="repeat" onClick={retry}>
            Réessayer
          </Button>
        }
      />
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon="mail"
        title="Aucune conversation"
        description="Depuis la fiche d’un trajet, contactez le conducteur pour convenir d’un point de rendez-vous précis."
        action={
          <ButtonLink to="/rides" variant="dark" leftIcon="search" size="sm">
            Trouver un trajet
          </ButtonLink>
        }
      />
    );
  }

  return (
    <ul className="flex flex-col gap-1" aria-label="Conversations">
      {items.map((c) => {
        const other = interlocutorOf(c, myId);
        const unread = isUnread(c, myId);
        const active = c.id === activeId;
        const when = c.lastMessageText !== null && c.lastMessageAt ? c.lastMessageAt : null;
        return (
          <li key={c.id}>
            <Link
              to={`/messages/${encodeURIComponent(c.id)}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-start gap-3 rounded-[14px] px-3 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                active ? 'bg-surface shadow-card' : 'hover:bg-ink/[0.04]',
              )}
            >
              <span className="relative">
                <UserAvatar name={other.name} size="md" />
                {unread && (
                  <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full bg-brand ring-2 ring-canvas" aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={cn('truncate text-[0.9375rem] text-ink', unread ? 'font-semibold' : 'font-medium')}>
                    {other.name}
                    <span className="ml-1.5 text-xs font-normal text-muted">{other.roleLabel}</span>
                  </span>
                  {when && (
                    <span className={cn('shrink-0 text-xs tabular', unread ? 'font-semibold text-brand-ink' : 'text-muted')}>
                      {formatRelativeTime(when, now)}
                    </span>
                  )}
                </span>
                <span className="block truncate text-xs text-muted">{rideSummary(c, now)}</span>
                <span className={cn('mt-0.5 block truncate text-sm', unread ? 'font-medium text-ink' : 'text-ink-soft')}>
                  {unread && <span className="sr-only">Non lu : </span>}
                  {previewOf(c, myId)}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

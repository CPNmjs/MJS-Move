/**
 * Messagerie trajet (/messages et /messages/:conversationId).
 * - Mobile : boîte de réception et fil sur des écrans séparés (le fil occupe toute la hauteur visible,
 *   zone de saisie au-dessus du clavier).
 * - Desktop (≥ lg) : maître-détail, liste à gauche, fil à droite.
 */
import type { CSSProperties } from 'react';
import { useParams } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { cn, Icon, PageHeader } from '@/ui';
import { ConversationList } from './ConversationList';
import { ConversationThread } from './ConversationThread';
import { useVisualViewport } from './hooks';

export default function MessagesPage() {
  const { conversationId } = useParams();
  const user = useCurrentUser();
  const viewport = useVisualViewport();
  const inThread = Boolean(conversationId);

  // Mobile : hauteur visible (réduite par le clavier) − barre de marque (3rem + bordure 1px + safe area).
  const threadStyle = {
    '--chat-vh': viewport.height ? `${viewport.height}px` : '100dvh',
  } as CSSProperties;

  return (
    <>
      <div className={inThread ? 'hidden lg:block' : undefined}>
        <PageHeader title="Messages" subtitle="Échangez avec vos covoitureurs et convenez d’un point de rendez-vous précis." />
      </div>

      <div
        style={threadStyle}
        className={cn(
          'lg:grid lg:h-[calc(100dvh-13rem)] lg:min-h-[28rem] lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[23rem_minmax(0,1fr)]',
        )}
      >
        <section aria-label="Conversations" className={cn('min-h-0 lg:overflow-y-auto lg:pr-1', inThread && 'hidden lg:block')}>
          <ConversationList myId={user.id} activeId={conversationId} />
        </section>

        <section
          aria-label="Conversation"
          className={cn(
            'min-h-0 flex-col overflow-hidden lg:flex lg:h-full lg:rounded-card lg:border lg:border-line lg:bg-canvas lg:shadow-card',
            inThread
              ? '-mx-[max(1rem,var(--safe-left))] -mt-5 flex h-[calc(var(--chat-vh)-3rem-1px-var(--safe-top))] sm:-mx-6 lg:mx-0 lg:mt-0'
              : 'hidden',
          )}
        >
          {conversationId ? (
            <ConversationThread key={conversationId} conversationId={conversationId} myId={user.id} keyboardOpen={viewport.keyboardOpen} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted">
              <Icon name="mail" size={28} className="text-faint" />
              Sélectionnez une conversation pour afficher les messages.
            </div>
          )}
        </section>
      </div>
    </>
  );
}

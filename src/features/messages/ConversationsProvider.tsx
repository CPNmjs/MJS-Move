import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { chatService, countUnread, type AppError, type Conversation } from '@/services';
import { ConversationsContext, type ConversationsState } from './conversationsContext';

/**
 * Abonnement UNIQUE à `chatService.watchMyConversations` pour l'utilisateur connecté.
 * Alimente la boîte de réception, le badge de la sidebar / barre mobile et la carte de l'accueil.
 */
export function ConversationsProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [items, setItems] = useState<Conversation[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const key = `${userId}#${attempt}`;
    const unsubscribe = chatService.watchMyConversations(
      (next) => {
        setItems(next);
        setError(null);
        setLoadedFor(key);
      },
      (e) => {
        setError(e);
        setLoadedFor(key);
        if (import.meta.env.DEV) console.warn('[messages] boîte de réception indisponible', e);
      },
    );
    return unsubscribe;
  }, [userId, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((a) => a + 1);
  }, []);

  const value = useMemo<ConversationsState>(
    () => ({
      items,
      loading: loadedFor !== `${userId}#${attempt}`,
      error,
      unread: error ? 0 : countUnread(items, userId),
      retry,
    }),
    [items, loadedFor, userId, attempt, error, retry],
  );

  return <ConversationsContext.Provider value={value}>{children}</ConversationsContext.Provider>;
}

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  // Changement d'utilisateur (déconnexion puis connexion sans rechargement) : ne jamais montrer
  // la boîte de réception du compte précédent.
  const [itemsFor, setItemsFor] = useState(userId);
  if (itemsFor !== userId) {
    setItemsFor(userId);
    setItems([]);
    setError(null);
  }
  // Réessais automatiques : juste après la connexion, Firestore peut encore utiliser l'ancien
  // jeton et refuser l'écoute (permission-denied → NOT_ALLOWED) ; l'écoute est alors définitivement close.
  const autoRetries = useRef(0);

  useEffect(() => {
    const key = `${userId}#${attempt}`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = chatService.watchMyConversations(
      (next) => {
        autoRetries.current = 0;
        setItems(next);
        setError(null);
        setLoadedFor(key);
      },
      (e) => {
        if (e.code === 'NOT_ALLOWED' && autoRetries.current < 3) {
          autoRetries.current += 1;
          timer = setTimeout(() => setAttempt((a) => a + 1), 500 * autoRetries.current);
          return;
        }
        setError(e);
        setLoadedFor(key);
        if (import.meta.env.DEV) console.warn('[messages] boîte de réception indisponible', e);
      },
    );
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [userId, attempt]);

  useEffect(() => {
    autoRetries.current = 0;
  }, [userId]);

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

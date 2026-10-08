import { createContext, useContext } from 'react';
import type { AppError, Conversation } from '@/services';

export interface ConversationsState {
  /** Conversations (≤ 30 plus récentes), triées par dernier message. */
  items: Conversation[];
  /** true jusqu'à la première émission. */
  loading: boolean;
  /** Dernière erreur du listener (null si OK). */
  error: AppError | null;
  /** Nb de conversations non lues pour l'utilisateur courant. */
  unread: number;
  /** Réabonne le listener (bouton « Réessayer »). */
  retry: () => void;
}

const EMPTY: ConversationsState = { items: [], loading: false, error: null, unread: 0, retry: () => {} };

export const ConversationsContext = createContext<ConversationsState>(EMPTY);

/** Boîte de réception temps réel partagée (un seul listener pour toute l'app, fourni par AppShell). */
export function useConversations(): ConversationsState {
  return useContext(ConversationsContext);
}

/** Nb de conversations non lues (badges de navigation, accueil). */
export function useUnreadConversations(): number {
  return useContext(ConversationsContext).unread;
}

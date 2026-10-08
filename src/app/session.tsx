import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { authService } from '@/services';
import type { UserPrivate } from '@/domain/types';

export interface SessionState {
  /** Utilisateur connecté (données privées) ou null. */
  user: UserPrivate | null;
  /** true tant que la première émission de session n'est pas arrivée. */
  loading: boolean;
}

const SessionContext = createContext<SessionState | null>(null);

/** Abonne l'app à `authService.onSession` et expose l'état via `useSession()`. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ user: null, loading: true });
  useEffect(() => authService.onSession((user) => setState({ user, loading: false })), []);
  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}

/** État de session : `{ user, loading }`. */
export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession doit être utilisé sous <SessionProvider>');
  return ctx;
}

/**
 * Utilisateur courant NON nul — à utiliser dans les pages protégées (sous RequireAuth).
 * Lève une erreur si appelé hors session.
 */
export function useCurrentUser(): UserPrivate {
  const { user } = useSession();
  if (!user) throw new Error('useCurrentUser appelé sans utilisateur connecté (route non protégée ?)');
  return user;
}

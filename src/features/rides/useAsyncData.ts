import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react';

export interface AsyncData<T> {
  /** Dernière donnée chargée (conservée pendant un rechargement). */
  data: T | undefined;
  error: unknown;
  /** Premier chargement en cours (pas encore de donnée). */
  loading: boolean;
  /** Rechargement en cours alors qu'une donnée est déjà affichée. */
  refreshing: boolean;
  reload: () => void;
}

/**
 * Charge une donnée asynchrone (appel de service) avec états chargement / erreur / rechargement.
 * Les réponses obsolètes (deps changées, démontage) sont ignorées.
 */
export function useAsyncData<T>(load: () => Promise<T>, deps: DependencyList): AsyncData<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(true);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let alive = true;
    setPending(true);
    loadRef.current().then(
      (value) => {
        if (!alive) return;
        setData(value);
        setError(null);
        setPending(false);
      },
      (e: unknown) => {
        if (!alive) return;
        setError(e);
        setPending(false);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps fournis par l'appelant
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading: pending && data === undefined, refreshing: pending && data !== undefined, reload };
}

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

/** `true` si le navigateur se déclare en ligne (mis à jour sur les événements online/offline). */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

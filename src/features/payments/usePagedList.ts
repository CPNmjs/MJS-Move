import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from '@/services';
import { mergeById } from './paymentsModel';

interface PagedState<T> {
  items: T[];
  cursor: unknown | null;
  loading: boolean;
  loadingMore: boolean;
}

interface InternalState<T> extends PagedState<T> {
  /** Clé de chargement à laquelle correspond cet état (sinon : état initial dérivé). */
  forKey: string;
}

const initial = <T>(forKey: string): InternalState<T> => ({ forKey, items: [], cursor: null, loading: true, loadingMore: false });

export interface PagedList<T> extends PagedState<T> {
  hasMore: boolean;
  /** Charge la page suivante (« Voir plus »). */
  loadMore: () => Promise<void>;
  /** Charge toutes les pages restantes (borné à `maxPages`). */
  loadAll: (maxPages?: number) => Promise<void>;
  /** Recharge depuis la première page. */
  reload: () => void;
  /** Mise à jour locale après une action réussie (évite un rechargement). */
  setItems: (update: (items: T[]) => T[]) => void;
}

/**
 * Liste paginée par curseur (`Page<T>` des services). `key` change → rechargement depuis le début.
 * Les réponses obsolètes (changement de clé pendant le chargement) sont ignorées.
 */
export function usePagedList<T extends { id: string }>(
  fetchPage: (cursor: unknown) => Promise<Page<T>>,
  key: string,
  onError: (e: unknown) => void,
): PagedList<T> {
  const [reloadToken, setReloadToken] = useState(0);
  const loadKey = `${key}#${reloadToken}`;
  const [stored, setState] = useState<InternalState<T>>(() => initial<T>(loadKey));
  // État dérivé : tant que la réponse de la clé courante n'est pas arrivée, on est en chargement initial.
  const state: PagedState<T> = stored.forKey === loadKey ? stored : initial<T>(loadKey);
  const fetchRef = useRef(fetchPage);
  const errorRef = useRef(onError);
  const gen = useRef(0);
  const busy = useRef(false);
  const cursorRef = useRef<unknown | null>(null);

  useEffect(() => {
    fetchRef.current = fetchPage;
    errorRef.current = onError;
  });

  useEffect(() => {
    const g = ++gen.current;
    busy.current = false;
    cursorRef.current = null;
    fetchRef.current(undefined).then(
      (page) => {
        if (g !== gen.current) return;
        cursorRef.current = page.nextCursor;
        setState({ forKey: loadKey, items: page.items, cursor: page.nextCursor, loading: false, loadingMore: false });
      },
      (e: unknown) => {
        if (g !== gen.current) return;
        setState({ ...initial<T>(loadKey), loading: false });
        errorRef.current(e);
      },
    );
  }, [loadKey]);

  const fetchNext = useCallback(async (maxPages: number) => {
    if (busy.current || cursorRef.current === null) return;
    busy.current = true;
    const g = gen.current;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      for (let i = 0; i < maxPages && cursorRef.current !== null; i++) {
        const page = await fetchRef.current(cursorRef.current);
        if (g !== gen.current) return;
        cursorRef.current = page.nextCursor;
        setState((s) => ({ ...s, items: mergeById(s.items, page.items), cursor: page.nextCursor }));
      }
    } catch (e) {
      if (g === gen.current) errorRef.current(e);
    } finally {
      if (g === gen.current) {
        busy.current = false;
        setState((s) => ({ ...s, loadingMore: false }));
      }
    }
  }, []);

  const loadMore = useCallback(() => fetchNext(1), [fetchNext]);
  const loadAll = useCallback((maxPages = 25) => fetchNext(maxPages), [fetchNext]);
  const reload = useCallback(() => setReloadToken((n) => n + 1), []);
  const setItems = useCallback((update: (items: T[]) => T[]) => setState((s) => ({ ...s, items: update(s.items) })), []);

  return { ...state, hasMore: state.cursor !== null, loadMore, loadAll, reload, setItems };
}

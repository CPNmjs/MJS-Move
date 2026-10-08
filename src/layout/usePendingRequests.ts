import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { adminService, bookingService } from '@/services';

const COUNTS_CHANGED_EVENT = 'mjs-move:counts-changed';

/**
 * À appeler après une action qui modifie un compteur de badge (validation d'un compte,
 * acceptation/refus d'une demande) : les badges de navigation se rafraîchissent sans
 * attendre un changement de page.
 */
export function notifyCountsChanged(): void {
  window.dispatchEvent(new Event(COUNTS_CHANGED_EVENT));
}

/**
 * Compteur rafraîchi à chaque changement de page, au retour au premier plan
 * et sur `notifyCountsChanged()`. Silencieux en cas d'erreur (badge masqué).
 */
function useRefreshedCount(fetcher: () => Promise<number>, enabled: boolean): number {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    };
    const onChanged = () => setTick((t) => t + 1);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener(COUNTS_CHANGED_EVENT, onChanged);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener(COUNTS_CHANGED_EVENT, onChanged);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetcher()
      .then((n) => {
        if (alive) setCount(n);
      })
      .catch(() => {
        if (alive) setCount(0);
      });
    return () => {
      alive = false;
    };
  }, [fetcher, enabled, pathname, tick]);

  return enabled ? count : 0;
}

const fetchPendingRequests = () => bookingService.countPendingRequestsForMe();
const fetchPendingUsers = () => adminService.countPendingUsers();

/** Nombre de demandes PENDING sur mes trajets (conducteur). */
export function usePendingRequests(enabled: boolean): number {
  return useRefreshedCount(fetchPendingRequests, enabled);
}

/** Nombre de comptes en attente de validation (ADMIN uniquement). */
export function usePendingUsers(enabled: boolean): number {
  return useRefreshedCount(fetchPendingUsers, enabled);
}

import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { adminService, bookingService } from '@/services';

/**
 * Compteur rafraîchi à chaque changement de page et au retour au premier plan.
 * Silencieux en cas d'erreur (badge masqué).
 */
function useRefreshedCount(fetcher: () => Promise<number>, enabled: boolean): number {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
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

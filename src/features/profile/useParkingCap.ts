import { useEffect, useState } from 'react';
import { useSession } from '@/app/session';
import { settingsService } from '@/services';

/**
 * Plafond MJS du parking annuel (`appSettings/global.maxAnnualParkingCostCents`).
 * `undefined` = inconnu (chargement, compte en attente de validation sans accès aux paramètres, erreur) ;
 * `null` = aucun plafond.
 */
export function useParkingCap(): number | null | undefined {
  const { user } = useSession();
  const active = user?.active === true;
  const [cap, setCap] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    // Un compte en attente de validation ne peut pas lire les paramètres : rien à afficher.
    if (!active) return;
    let current = true;
    settingsService.getSettings().then(
      (s) => {
        if (current) setCap(s.maxAnnualParkingCostCents);
      },
      () => {
        /* information non bloquante : on n'affiche simplement pas le plafond */
      },
    );
    return () => {
      current = false;
    };
  }, [active]);
  return active ? cap : undefined;
}

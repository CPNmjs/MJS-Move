import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { chatService } from '@/services';
import { useToast } from '@/ui';

/**
 * Ouvre (crée si besoin) la conversation d'un trajet puis navigue vers le fil.
 * `busyKey` = clé de l'ouverture en cours (passengerId côté conducteur, rideId côté passager).
 */
export function useOpenConversation() {
  const navigate = useNavigate();
  const toast = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const open = useCallback(
    async (rideId: string, passengerId?: string) => {
      const key = passengerId ?? rideId;
      setBusyKey(key);
      try {
        const id = await chatService.openConversation(rideId, passengerId);
        navigate(`/messages/${encodeURIComponent(id)}`);
      } catch (e) {
        toast.error(e);
      } finally {
        setBusyKey(null);
      }
    },
    [navigate, toast],
  );

  return { open, busyKey };
}

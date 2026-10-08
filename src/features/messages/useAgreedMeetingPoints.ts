import { useEffect, useMemo, useState } from 'react';
import { chatService, type AgreedMeetingPoint } from '@/services';
import { useConversations } from './conversationsContext';
import { conversationIdOf } from './meetingPointModel';

export interface AgreedMeetingPoints {
  /** passengerId → point convenu (null : aucun / indisponible ; absent : en cours de chargement). */
  points: ReadonlyMap<string, AgreedMeetingPoint | null>;
  loading: boolean;
}

/**
 * Points de RDV convenus d'un trajet pour une liste de passagers (`[moi]` côté passager).
 * Lectures `getAgreedMeetingPoint` lancées en parallèle (une erreur → null, jamais bloquant),
 * remplacées en temps réel par la conversation de la boîte de réception quand elle y figure
 * (aucun listener supplémentaire : on réutilise celui de ConversationsProvider).
 */
export function useAgreedMeetingPoints(rideId: string | null, passengerIds: readonly string[]): AgreedMeetingPoints {
  const inbox = useConversations();
  const key = rideId ? `${rideId}|${[...passengerIds].sort().join(',')}` : '';
  const [fetched, setFetched] = useState<{ key: string; points: Map<string, AgreedMeetingPoint | null> } | null>(null);

  useEffect(() => {
    if (!rideId || passengerIds.length === 0) return;
    let alive = true;
    const ids = [...passengerIds];
    void Promise.all(ids.map((pid) => chatService.getAgreedMeetingPoint(rideId, pid).catch(() => null))).then((list) => {
      if (!alive) return;
      setFetched({ key, points: new Map(ids.map((pid, i) => [pid, list[i] ?? null])) });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume rideId + passengerIds
  }, [key]);

  return useMemo(() => {
    const points = new Map<string, AgreedMeetingPoint | null>();
    if (!rideId) return { points, loading: false };
    const base = fetched?.key === key ? fetched.points : null;
    for (const pid of passengerIds) {
      const live = inbox.error ? undefined : inbox.items.find((c) => c.id === conversationIdOf(rideId, pid));
      if (live) points.set(pid, live.agreedMeetingPoint);
      else if (base?.has(pid)) points.set(pid, base.get(pid) ?? null);
    }
    return { points, loading: passengerIds.length > 0 && points.size < passengerIds.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume rideId + passengerIds
  }, [key, fetched, inbox.items, inbox.error]);
}

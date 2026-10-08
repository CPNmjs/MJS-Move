import { useEffect, useState } from 'react';

/** Date courante rafraîchie périodiquement (heures relatives de la boîte de réception). */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

export interface ViewportState {
  /** Hauteur visible (px) : se réduit quand le clavier virtuel est ouvert (iOS / Android). */
  height: number | null;
  /** Clavier virtuel probablement ouvert (la safe area basse est alors masquée par le clavier). */
  keyboardOpen: boolean;
}

function readViewport(): ViewportState {
  if (typeof window === 'undefined' || !window.visualViewport) return { height: null, keyboardOpen: false };
  const vv = window.visualViewport;
  return { height: Math.round(vv.height), keyboardOpen: window.innerHeight - vv.height > 120 };
}

/** Suit `window.visualViewport` pour garder la zone de saisie au-dessus du clavier. */
export function useVisualViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>(readViewport);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setState((prev) => {
        const next = readViewport();
        return prev.height === next.height && prev.keyboardOpen === next.keyboardOpen ? prev : next;
      });
    };
    vv.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      vv.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return state;
}

/** L'onglet est-il visible ? */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

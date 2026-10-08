/**
 * Retour haptique léger si l'appareil le permet (Android/Chrome).
 * Silencieux ailleurs (iOS Safari ne supporte pas `navigator.vibrate`).
 */
export function haptic(pattern: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    /* ignore */
  }
}

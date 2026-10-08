import type { RoundingRule } from '../types';

/** Pas d'arrondi (en centimes) associé à chaque règle. */
export const ROUNDING_STEP_CENTS: Readonly<Record<RoundingRule, number>> = Object.freeze({
  CENT: 1,
  TEN_CENTS: 10,
  FIFTY_CENTS: 50,
});

/**
 * Tolérance absorbant les erreurs de virgule flottante (ex. 0.1 + 0.2) avant arrondi,
 * pour qu'une valeur "mathématiquement" à mi-chemin soit bien arrondie vers le haut.
 */
const EPSILON = 1e-9;

/**
 * Arrondit un montant en centimes au multiple le plus proche du pas de la règle.
 *
 * Règle : **arrondi au plus proche, demi vers le haut** (vers +∞).
 * - `CENT`        : au centime        (416,4 → 416 ; 416,5 → 417)
 * - `TEN_CENTS`   : aux 0,10 € près   (414 → 410 ; 415 → 420)
 * - `FIFTY_CENTS` : aux 0,50 € près   (424 → 400 ; 425 → 450)
 *
 * Entrée non finie (NaN, ±Infinity) → 0. Le résultat est toujours un entier.
 */
export function applyMoneyRounding(cents: number, rule: RoundingRule): number {
  if (!Number.isFinite(cents)) return 0;
  const step = ROUNDING_STEP_CENTS[rule] ?? 1;
  const rounded = Math.floor(cents / step + 0.5 + EPSILON) * step;
  // Évite -0.
  return rounded === 0 ? 0 : rounded;
}

/** Arrondi interne au centime (demi vers le haut), utilisé pour les montants intermédiaires. */
export function roundToCent(cents: number): number {
  return applyMoneyRounding(cents, 'CENT');
}

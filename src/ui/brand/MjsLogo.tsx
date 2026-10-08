import { cn } from '../cn';
import { MjsEmblem } from './MjsEmblem';

export interface MjsLogoProps {
  /**
   * - `app` (défaut) : emblème + « MJS Move » + baseline discrète.
   * - `compact` : emblème + « MJS Move » sur une ligne.
   * - `wordmark` : wordmark institutionnel « MANUFACTURE JOAILLIÈRE / SUISSE » centré sous l'emblème.
   */
  variant?: 'app' | 'compact' | 'wordmark';
  /** Taille de l'emblème en px. */
  emblemSize?: number;
  className?: string;
}

/** Logo MJS Move. Le texte est réel (pas une image) pour la netteté et l'accessibilité. */
export function MjsLogo({ variant = 'app', emblemSize, className }: MjsLogoProps) {
  if (variant === 'wordmark') {
    return (
      <div className={cn('flex flex-col items-center text-center text-ink', className)} aria-label="Manufacture Joaillière Suisse" role="img">
        <MjsEmblem size={emblemSize ?? 36} />
        <span className="mt-4 text-[0.95rem] font-semibold uppercase leading-none tracking-[0.04em]" aria-hidden>
          Manufacture Joaillière
        </span>
        <span className="mt-2 text-[0.7rem] font-semibold uppercase leading-none tracking-[0.28em]" aria-hidden>
          Suisse
        </span>
      </div>
    );
  }
  const size = emblemSize ?? (variant === 'compact' ? 24 : 32);
  return (
    <div className={cn('flex items-center gap-3 text-ink', className)}>
      <MjsEmblem size={size} />
      <div className="flex flex-col leading-none">
        <span className="font-display text-[1.05rem] font-semibold tracking-tight">
          MJS <span className="font-normal text-ink-soft">Move</span>
        </span>
        {variant === 'app' && (
          <span className="mt-1 text-[0.6rem] font-semibold uppercase tracking-[0.18em] text-muted">
            Manufacture Joaillière Suisse
          </span>
        )}
      </div>
    </div>
  );
}

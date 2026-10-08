import { cn } from './cn';

export interface SpinnerProps {
  /** Taille en px (défaut 20). */
  size?: number;
  /** Texte lu par les lecteurs d'écran (défaut « Chargement… »). `null` = décoratif. */
  label?: string | null;
  className?: string;
}

/** Indicateur de chargement circulaire, hérite de la couleur du texte. */
export function Spinner({ size = 20, label = 'Chargement…', className }: SpinnerProps) {
  return (
    <span role={label ? 'status' : undefined} className={cn('inline-flex items-center', className)}>
      <svg viewBox="0 0 24 24" width={size} height={size} className="animate-spin" aria-hidden>
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

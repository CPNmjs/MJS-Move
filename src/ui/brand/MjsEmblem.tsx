import { cn } from '../cn';

/** Tracé de l'étoile MJS à 4 branches (viewBox 0 0 100 100), réutilisé pour les icônes PWA. */
export const MJS_STAR_PATH = 'M50 21 C52.2 40.5 59.5 47.8 79 50 C59.5 52.2 52.2 59.5 50 79 C47.8 59.5 40.5 52.2 21 50 C40.5 47.8 47.8 40.5 50 21 Z';

export interface MjsEmblemProps {
  /** Côté en px (ou toute valeur CSS). Défaut 32. */
  size?: number | string;
  /** Libellé accessible ; si absent, l'emblème est décoratif (aria-hidden). */
  title?: string;
  /** Variante : rouge MJS (défaut) ou monochrome (blanc sur anthracite). */
  tone?: 'brand' | 'ink' | 'white';
  className?: string;
}

/**
 * Emblème MJS vectoriel : carré rouge #D70215 et étoile blanche à 4 branches.
 * Recréé fidèlement à partir de `public/brand/mjs-logo.png`.
 */
export function MjsEmblem({ size = 32, title, tone = 'brand', className }: MjsEmblemProps) {
  const bg = tone === 'brand' ? '#D70215' : tone === 'ink' ? '#1A1A1A' : '#FFFFFF';
  const fg = tone === 'white' ? '#D70215' : '#FFFFFF';
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="100" height="100" fill={bg} />
      <path d={MJS_STAR_PATH} fill={fg} />
    </svg>
  );
}

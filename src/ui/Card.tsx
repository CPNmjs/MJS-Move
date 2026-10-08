import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Espacement interne (défaut `md`). */
  padding?: 'none' | 'sm' | 'md' | 'lg';
  /** Effet de survol (desktop) + pressé (mobile) pour une carte cliquable. */
  interactive?: boolean;
  /** Variante de fond : `surface` blanc (défaut), `sunken` en creux, `ink` anthracite (mise en avant). */
  tone?: 'surface' | 'sunken' | 'ink';
  /** Élément HTML rendu (défaut `div`). */
  as?: 'div' | 'section' | 'article' | 'li';
}

const paddings = { none: '', sm: 'p-3', md: 'p-4 sm:p-5', lg: 'p-5 sm:p-7' } as const;
const tones = {
  surface: 'bg-surface border border-line shadow-card',
  sunken: 'bg-sunken border border-transparent',
  ink: 'bg-ink text-white border border-ink',
} as const;

/** Classes de carte réutilisables (ex. pour un `<Link>` stylé en carte). */
export function cardClasses(opts: { padding?: CardProps['padding']; interactive?: boolean; tone?: CardProps['tone'] } = {}): string {
  const { padding = 'md', interactive = false, tone = 'surface' } = opts;
  return cn(
    'block rounded-card',
    tones[tone],
    paddings[padding],
    interactive &&
      'cursor-pointer text-left transition-[box-shadow,border-color,transform] duration-200 hover:border-line-strong hover:shadow-raised active:scale-[0.99]',
  );
}

/** Conteneur de base (fond blanc, bordure fine, ombre douce, rayon 16 px). */
export function Card({ padding = 'md', interactive = false, tone = 'surface', as = 'div', className, ...rest }: CardProps) {
  const Tag = as as 'div'; // même jeu d'attributs HTML de base
  return <Tag className={cn(cardClasses({ padding, interactive, tone }), className)} {...rest} />;
}

export interface SectionProps {
  title: ReactNode;
  /** Sous-titre court sous le titre. */
  description?: ReactNode;
  /** Élément à droite du titre (ex. lien « Tout voir »). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Section de page : titre + action optionnelle + contenu. */
export function Section({ title, description, action, children, className }: SectionProps) {
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-ink sm:text-lg">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

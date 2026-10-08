import type { ReactNode } from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';

export interface EmptyStateProps {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  /** Action(s) — ex. `<ButtonLink to="/offer">Proposer un trajet</ButtonLink>`. */
  action?: ReactNode;
  /** `card` (défaut) encadré ; `plain` sans fond. */
  variant?: 'card' | 'plain';
  className?: string;
}

/** État vide explicite : ce qu'il se passe et quoi faire ensuite. */
export function EmptyState({ icon = 'sparkle', title, description, action, variant = 'card', className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center px-6 py-10 text-center',
        variant === 'card' && 'rounded-card border border-dashed border-line-strong bg-surface/60',
        className,
      )}
    >
      <span className="inline-flex size-12 items-center justify-center rounded-full bg-gold-soft text-gold-ink">
        <Icon name={icon} size={22} />
      </span>
      <h3 className="mt-4 font-display text-base font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

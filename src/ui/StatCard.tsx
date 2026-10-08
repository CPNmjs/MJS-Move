import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cardClasses } from './Card';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';
import { Skeleton } from './Skeleton';

export interface StatCardProps {
  label: ReactNode;
  /** Valeur déjà formatée (ex. `formatMoney(cents)`, `"12"`). */
  value: ReactNode;
  /** Précision sous la valeur. */
  hint?: ReactNode;
  icon?: IconName;
  /**
   * `default` neutre ; `brand` met en avant (fond anthracite, accent rouge) — à réserver au chiffre clé de l'écran ;
   * `success` / `warning` / `gold` colorent l'icône.
   */
  tone?: 'default' | 'brand' | 'success' | 'warning' | 'gold';
  loading?: boolean;
  /** Rend la carte cliquable vers une route. */
  to?: string;
  className?: string;
}

const iconTone = {
  default: 'bg-sunken text-ink-soft',
  brand: 'bg-brand text-white',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  gold: 'bg-gold-soft text-gold-ink',
} as const;

/** Chiffre clé (dashboard, paiements, admin). */
export function StatCard({ label, value, hint, icon, tone = 'default', loading, to, className }: StatCardProps) {
  const dark = tone === 'brand';
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className={cn('text-sm font-medium', dark ? 'text-white/75' : 'text-muted')}>{label}</p>
        {icon && (
          <span className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-[10px]', iconTone[tone])}>
            <Icon name={icon} size={18} />
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className={cn('mt-2 h-8 w-28', dark && 'opacity-30')} />
      ) : (
        <p className={cn('mt-1 font-display text-[1.75rem] font-semibold leading-tight tracking-tight tabular', dark ? 'text-white' : 'text-ink')}>{value}</p>
      )}
      {hint && <p className={cn('mt-1 text-xs', dark ? 'text-white/65' : 'text-muted')}>{hint}</p>}
      {to && (
        <Icon name="arrow-right" size={16} className={cn('absolute bottom-4 right-4 transition-transform group-hover:translate-x-0.5', dark ? 'text-white/60' : 'text-faint')} />
      )}
    </>
  );
  const cls = cn(cardClasses({ tone: dark ? 'ink' : 'surface', interactive: Boolean(to) }), 'group relative', className);
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

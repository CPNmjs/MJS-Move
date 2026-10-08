import type { ReactNode } from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';

export type BadgeTone = 'neutral' | 'brand' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'ink';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-sunken text-ink-soft',
  brand: 'bg-brand-soft text-brand-ink',
  gold: 'bg-gold-soft text-gold-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
  ink: 'bg-ink text-white',
};

const dots: Record<BadgeTone, string> = {
  neutral: 'bg-faint',
  brand: 'bg-brand',
  gold: 'bg-gold',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  ink: 'bg-white',
};

export interface BadgeProps {
  tone?: BadgeTone;
  /** Pastille de couleur devant le texte. */
  dot?: boolean;
  icon?: IconName;
  size?: 'sm' | 'md';
  children: ReactNode;
  className?: string;
}

/** Pastille de texte courte (statut, étiquette). */
export function Badge({ tone = 'neutral', dot, icon, size = 'sm', children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full font-medium',
        size === 'sm' ? 'h-6 px-2.5 text-xs' : 'h-7 px-3 text-[0.8125rem]',
        tones[tone],
        className,
      )}
    >
      {dot && <span className={cn('size-1.5 rounded-full', dots[tone])} aria-hidden />}
      {icon && <Icon name={icon} size={size === 'sm' ? 13 : 15} strokeWidth={2} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

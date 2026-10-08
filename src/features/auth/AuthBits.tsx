import type { ReactNode } from 'react';
import { cn, Icon } from '@/ui';

/** Bandeau d'erreur de formulaire (annoncé aux lecteurs d'écran). */
export function FormAlert({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'success' | 'info' }) {
  const styles = {
    danger: 'border-danger/25 bg-danger-soft text-danger-ink',
    success: 'border-success/25 bg-success-soft text-success-ink',
    info: 'border-info/25 bg-info-soft text-info-ink',
  } as const;
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-field border px-3.5 py-3 text-sm animate-fade-in', styles[tone])}
    >
      <Icon name={tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert'} size={18} className="mt-px shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Titre d'écran invité (dans AuthLayout, sans PageHeader). */
export function AuthHeading({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: ReactNode }) {
  return (
    <header className="mb-8">
      {eyebrow && <p className="brand-caps mb-2 text-[0.6875rem] text-muted">{eyebrow}</p>}
      <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
      {subtitle && <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted">{subtitle}</p>}
    </header>
  );
}

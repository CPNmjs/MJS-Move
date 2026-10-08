import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from './cn';
import { Icon } from './Icon';

export interface PageHeaderProps {
  title: ReactNode;
  /** Phrase d'accompagnement sous le titre. */
  subtitle?: ReactNode;
  /** Sur-titre en capitales espacées (ex. « Administration »). */
  eyebrow?: ReactNode;
  /** Actions à droite (desktop) / sous le titre (mobile). */
  actions?: ReactNode;
  /**
   * Lien retour : chemin (`'/my-rides'`) ou `true` pour revenir à la page précédente (historique).
   */
  back?: string | true;
  backLabel?: string;
  className?: string;
}

/** En-tête de page : retour éventuel, sur-titre, titre H1, sous-titre, actions. */
export function PageHeader({ title, subtitle, eyebrow, actions, back, backLabel = 'Retour', className }: PageHeaderProps) {
  const navigate = useNavigate();
  const backCls =
    'mb-3 -ml-2 inline-flex h-9 items-center gap-1 rounded-[10px] px-2 text-sm font-medium text-muted transition-colors hover:bg-ink/5 hover:text-ink';
  return (
    <header className={cn('mb-6 lg:mb-8', className)}>
      {back === true ? (
        <button type="button" className={backCls} onClick={() => navigate(-1)}>
          <Icon name="chevron-left" size={18} />
          {backLabel}
        </button>
      ) : back ? (
        <Link to={back} className={backCls}>
          <Icon name="chevron-left" size={18} />
          {backLabel}
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className="brand-caps mb-1.5 text-[0.6875rem] text-muted">{eyebrow}</p>}
          <h1 className="font-display text-[1.625rem] font-semibold leading-tight tracking-tight text-ink lg:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1.5 max-w-2xl text-[0.9375rem] text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}

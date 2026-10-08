import type { ReactNode } from 'react';
import { cn } from './cn';
import { Badge } from './Badge';

export interface AdminSettingFieldProps {
  /** Nom du paramètre. */
  title: ReactNode;
  /** Explication métier : à quoi sert ce paramètre, quel impact. */
  description?: ReactNode;
  /** Contrôle de saisie (NumberField hideLabel, MoneyField, Toggle, Select, SegmentedControl…). */
  children: ReactNode;
  /** Valeur actuellement enregistrée, affichée en rappel (ex. « 2.00 CHF/L »). */
  currentValue?: ReactNode;
  /** Indique une modification non enregistrée. */
  modified?: boolean;
  /** Résultat calculé dérivé (ex. « = 228 jours travaillés »). */
  computed?: ReactNode;
  className?: string;
}

/**
 * Ligne de réglage administrateur : libellé + explication à gauche, contrôle à droite (desktop), empilés sur mobile.
 * Les champs passés en enfants doivent avoir un label accessible (utiliser `hideLabel` + `label`).
 */
export function AdminSettingField({ title, description, children, currentValue, modified, computed, className }: AdminSettingFieldProps) {
  return (
    <div className={cn('grid gap-3 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:gap-8', className)}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[0.9375rem] font-semibold text-ink">{title}</h3>
          {modified && (
            <Badge tone="gold" dot>
              Modifié
            </Badge>
          )}
        </div>
        {description && <p className="mt-1 text-sm leading-relaxed text-muted">{description}</p>}
        {currentValue !== undefined && (
          <p className="mt-1.5 text-xs text-muted">
            Valeur enregistrée : <span className="font-medium text-ink-soft tabular">{currentValue}</span>
          </p>
        )}
      </div>
      <div className="min-w-0">
        {children}
        {computed && <p className="mt-2 text-sm text-ink-soft tabular">{computed}</p>}
      </div>
    </div>
  );
}

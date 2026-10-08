import type { ReactNode } from 'react';
import { cn } from './cn';
import { Icon } from './Icon';

/** Classes communes des champs de saisie (hauteur 48 px, focus anthracite, erreur rouge). */
export function inputClasses(opts: { invalid?: boolean; hasLeft?: boolean; hasRight?: boolean } = {}): string {
  return cn(
    'h-12 w-full rounded-field border bg-surface px-3.5 text-[0.9375rem] text-ink placeholder:text-faint transition-[border-color,box-shadow] duration-150',
    'focus:outline-none focus:ring-4',
    'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted',
    opts.invalid
      ? 'border-danger focus:border-danger focus:ring-danger/15'
      : 'border-line-strong hover:border-ink/30 focus:border-ink focus:ring-ink/10',
    opts.hasLeft && 'pl-10',
    opts.hasRight && 'pr-12',
  );
}

export interface FieldProps {
  /** id du contrôle (lié au label). */
  id: string;
  label?: ReactNode;
  /** Texte d'aide sous le champ. */
  hint?: ReactNode;
  /** Message d'erreur (remplace l'aide, annoncé par les lecteurs d'écran). */
  error?: ReactNode;
  required?: boolean;
  /** Masque visuellement le label (reste accessible). */
  hideLabel?: boolean;
  children: ReactNode;
  className?: string;
}

/** Identifiants aria-describedby d'un champ. */
export function describedBy(id: string, hint?: ReactNode, error?: ReactNode): string | undefined {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

/** Enveloppe label + contrôle + aide/erreur. Utilisée par tous les champs du design system. */
export function Field({ id, label, hint, error, required, hideLabel, children, className }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={id} className={cn('text-sm font-medium text-ink', hideLabel && 'sr-only')}>
          {label}
          {required && (
            <span className="ml-0.5 text-brand" aria-hidden>
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-danger-ink" role="alert">
          <Icon name="alert" size={16} className="mt-0.5" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

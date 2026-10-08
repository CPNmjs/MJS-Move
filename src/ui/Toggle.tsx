import { useId, type ReactNode } from 'react';
import { cn } from './cn';
import { haptic } from './haptics';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Libellé visible (sinon fournir `ariaLabel`). */
  label?: ReactNode;
  description?: ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  /** Place le label à gauche et l'interrupteur à droite (ligne de réglage). */
  layout?: 'inline' | 'row';
  className?: string;
}

/** Interrupteur on/off (`role="switch"`). */
export function Toggle({ checked, onChange, label, description, ariaLabel, disabled, layout = 'row', className }: ToggleProps) {
  const id = useId();
  const sw = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ? undefined : ariaLabel}
      aria-labelledby={label ? `${id}-label` : undefined}
      aria-describedby={description ? `${id}-desc` : undefined}
      disabled={disabled}
      onClick={() => {
        haptic(6);
        onChange(!checked);
      }}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45',
        checked ? 'bg-ink' : 'bg-line-strong',
      )}
    >
      <span
        className={cn(
          'inline-block size-5.5 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-transform duration-200',
          checked ? 'translate-x-[1.375rem]' : 'translate-x-[0.1875rem]',
        )}
      />
    </button>
  );
  if (!label) return <span className={className}>{sw}</span>;
  return (
    <div className={cn('flex items-center gap-4', layout === 'row' ? 'justify-between' : 'flex-row-reverse justify-end', className)}>
      <div className="min-w-0">
        <label id={`${id}-label`} htmlFor={id} className="cursor-pointer text-sm font-medium text-ink">
          {label}
        </label>
        {description && (
          <p id={`${id}-desc`} className="text-sm text-muted">
            {description}
          </p>
        )}
      </div>
      {sw}
    </div>
  );
}

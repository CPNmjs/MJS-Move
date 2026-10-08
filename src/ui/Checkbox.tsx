import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';
import { Icon } from './Icon';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'size'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Libellé visible ; sinon fournir `aria-label`. */
  label?: ReactNode;
  description?: ReactNode;
}

/** Case à cocher accessible (input natif masqué + rendu personnalisé). */
export function Checkbox({ checked, onChange, label, description, className, disabled, ...rest }: CheckboxProps) {
  return (
    <label className={cn('inline-flex cursor-pointer items-start gap-3', disabled && 'cursor-not-allowed opacity-50', className)}>
      <span className="relative mt-0.5 inline-flex size-5 shrink-0">
        <input
          type="checkbox"
          className="peer absolute inset-0 size-5 cursor-pointer appearance-none rounded-[6px] border-[1.5px] border-line-strong bg-surface transition-colors checked:border-ink checked:bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          {...rest}
        />
        <Icon name="check" size={14} strokeWidth={2.5} className="pointer-events-none absolute left-[3px] top-[3px] text-white opacity-0 peer-checked:opacity-100" />
      </span>
      {(label || description) && (
        <span className="flex flex-col">
          {label && <span className="text-sm font-medium text-ink">{label}</span>}
          {description && <span className="text-sm text-muted">{description}</span>}
        </span>
      )}
    </label>
  );
}

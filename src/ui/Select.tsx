import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cn } from './cn';
import { describedBy, Field, inputClasses } from './Field';
import { Icon } from './Icon';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string>
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'children'> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  options: ReadonlyArray<SelectOption<T>>;
  value: T | '';
  onChange: (value: T) => void;
  /** Option vide initiale (« Choisir… »). */
  placeholder?: string;
}

/** Liste déroulante native stylée (meilleure ergonomie mobile qu'un menu custom). */
export function Select<T extends string = string>({
  label,
  hint,
  error,
  hideLabel,
  options,
  value,
  onChange,
  placeholder,
  id,
  required,
  className,
  ...rest
}: SelectProps<T>) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <Field id={fieldId} label={label} hint={hint} error={error} required={required} hideLabel={hideLabel}>
      <div className="relative">
        <select
          id={fieldId}
          value={value}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          onChange={(e) => onChange(e.target.value as T)}
          className={cn(inputClasses({ invalid: Boolean(error) }), 'appearance-none pr-10', value === '' && 'text-faint', className)}
          {...rest}
        >
          {placeholder !== undefined && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={18} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" />
      </div>
    </Field>
  );
}

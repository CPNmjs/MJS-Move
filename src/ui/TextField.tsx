import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { describedBy, Field, inputClasses } from './Field';
import { Icon, type IconName } from './Icon';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  /** Icône à gauche dans le champ. */
  leftIcon?: IconName;
  /** Élément à droite (unité, bouton…). Pour `type="password"`, un bouton afficher/masquer est ajouté automatiquement. */
  suffix?: ReactNode;
  containerClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Champ texte avec label, aide et erreur accessibles.
 * @example <TextField label="E-mail" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
 */
export function TextField({
  label,
  hint,
  error,
  hideLabel,
  leftIcon,
  suffix,
  id,
  required,
  type = 'text',
  className,
  containerClassName,
  ref,
  ...rest
}: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === 'password';
  const right =
    suffix ??
    (isPassword ? (
      <button
        type="button"
        className="inline-flex size-9 items-center justify-center rounded-[10px] text-muted hover:bg-ink/5 hover:text-ink"
        onClick={() => setReveal((r) => !r)}
        aria-label={reveal ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        aria-pressed={reveal}
      >
        <Icon name={reveal ? 'eye-off' : 'eye'} size={18} />
      </button>
    ) : null);

  return (
    <Field id={fieldId} label={label} hint={hint} error={error} required={required} hideLabel={hideLabel} className={containerClassName}>
      <div className="relative">
        {leftIcon && <Icon name={leftIcon} size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />}
        <input
          ref={ref}
          id={fieldId}
          type={isPassword && reveal ? 'text' : type}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          className={inputClasses({ invalid: Boolean(error), hasLeft: Boolean(leftIcon), hasRight: Boolean(right) }) + (className ? ` ${className}` : '')}
          {...rest}
        />
        {right && <div className="absolute inset-y-0 right-1.5 flex items-center text-sm text-muted">{right}</div>}
      </div>
    </Field>
  );
}

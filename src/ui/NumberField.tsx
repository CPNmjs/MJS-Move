import { useEffect, useId, useState, type ReactNode } from 'react';
import { cn } from './cn';
import { describedBy, Field, inputClasses } from './Field';
import { IconButton } from './IconButton';

export interface NumberFieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  /** Valeur numérique ou `null` si vide. */
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  /** Pas des boutons +/− (défaut 1). */
  step?: number;
  /** Nombre de décimales autorisées (défaut 0 = entier). La virgule est acceptée. */
  decimals?: number;
  /** Unité affichée à droite (« CHF », « L/100 km », « jours »). */
  unit?: string;
  /** Affiche des boutons − / + (stepper tactile). */
  stepper?: boolean;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  name?: string;
  className?: string;
}

const toText = (v: number | null, decimals: number) =>
  v === null ? '' : decimals > 0 ? v.toFixed(decimals).replace('.', ',').replace(/,?0+$/, (m) => (m.startsWith(',') ? '' : m)) : String(v);

function parse(text: string, decimals: number): number | null | 'invalid' {
  const t = text.trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const re = decimals > 0 ? new RegExp(`^-?\\d*(\\.\\d{0,${decimals}})?$`) : /^-?\d*$/;
  if (!re.test(t)) return 'invalid';
  const n = Number(t);
  return Number.isFinite(n) ? n : 'invalid';
}

/**
 * Champ numérique tolérant (virgule FR), clavier numérique mobile, bornes min/max, stepper optionnel.
 * @example <NumberField label="Consommation" unit="L/100 km" decimals={1} value={c} onChange={setC} />
 */
export function NumberField({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
  min,
  max,
  step = 1,
  decimals = 0,
  unit,
  stepper,
  required,
  disabled,
  placeholder,
  id,
  name,
  className,
}: NumberFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const [text, setText] = useState(() => toText(value, decimals));

  // Synchronise le texte si la valeur change de l'extérieur.
  useEffect(() => {
    const parsed = parse(text, decimals);
    if (parsed !== value) setText(toText(value, decimals));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, decimals]);

  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const bump = (dir: 1 | -1) => {
    const next = clamp(Number(((value ?? min ?? 0) + dir * step).toFixed(decimals)));
    onChange(next);
    setText(toText(next, decimals));
  };

  const input = (
    <div className="relative flex-1">
      <input
        id={fieldId}
        name={name}
        type="text"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(inputClasses({ invalid: Boolean(error), hasRight: Boolean(unit) }), 'tabular', stepper && 'text-center', className)}
        onChange={(e) => {
          const t = e.target.value;
          const parsed = parse(t, decimals);
          if (parsed === 'invalid') return;
          setText(t);
          onChange(parsed);
        }}
        onBlur={() => {
          if (value !== null) {
            const c = clamp(value);
            if (c !== value) onChange(c);
            setText(toText(c, decimals));
          }
        }}
      />
      {unit && <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-muted">{unit}</span>}
    </div>
  );

  return (
    <Field id={fieldId} label={label} hint={hint} error={error} required={required} hideLabel={hideLabel}>
      {stepper ? (
        <div className="flex items-center gap-2">
          <IconButton icon="minus" label="Diminuer" variant="secondary" size="lg" disabled={disabled || (min !== undefined && (value ?? min) <= min)} onClick={() => bump(-1)} />
          {input}
          <IconButton icon="plus" label="Augmenter" variant="secondary" size="lg" disabled={disabled || (max !== undefined && (value ?? 0) >= max)} onClick={() => bump(1)} />
        </div>
      ) : (
        input
      )}
    </Field>
  );
}

export interface MoneyFieldProps extends Omit<NumberFieldProps, 'value' | 'onChange' | 'decimals' | 'unit' | 'min' | 'max' | 'step'> {
  /** Montant en centimes (ou null). */
  valueCents: number | null;
  onChangeCents: (cents: number | null) => void;
  /** Bornes en centimes. */
  minCents?: number;
  maxCents?: number;
}

/**
 * Saisie d'un montant en francs suisses (CHF), stocké en centimes entiers (virgule ou point acceptés).
 * @example <MoneyField label="Péage" valueCents={toll} onChangeCents={setToll} minCents={0} />
 */
export function MoneyField({ valueCents, onChangeCents, minCents, maxCents, ...rest }: MoneyFieldProps) {
  return (
    <NumberField
      {...rest}
      decimals={2}
      unit="CHF"
      step={0.5}
      min={minCents !== undefined ? minCents / 100 : undefined}
      max={maxCents !== undefined ? maxCents / 100 : undefined}
      value={valueCents === null ? null : valueCents / 100}
      onChange={(v) => onChangeCents(v === null ? null : Math.round(v * 100))}
    />
  );
}

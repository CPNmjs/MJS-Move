import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';
import { Spinner } from './Spinner';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName | 'chevron';
  /** Libellé accessible OBLIGATOIRE (aria-label + infobulle). */
  label: string;
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const variantCls = {
  ghost: 'text-ink-soft hover:bg-ink/[0.06] hover:text-ink',
  secondary: 'border border-line-strong bg-surface text-ink shadow-card hover:bg-sunken/60',
  primary: 'bg-brand text-white hover:bg-brand-hover',
  danger: 'text-danger hover:bg-danger-soft',
} as const;

const sizeCls = { sm: 'size-9 rounded-[10px]', md: 'size-11 rounded-field', lg: 'size-12 rounded-[14px]' } as const;
const iconPx = { sm: 18, md: 20, lg: 22 } as const;

/** Bouton carré contenant uniquement une icône (zone tactile ≥ 36 px, 44 px par défaut). */
export function IconButton({ icon, label, variant = 'ghost', size = 'md', loading, disabled, className, type = 'button', ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-[background-color,color,transform] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-45',
        variantCls[variant],
        sizeCls[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={iconPx[size]} label={null} /> : <Icon name={icon} size={iconPx[size]} />}
    </button>
  );
}

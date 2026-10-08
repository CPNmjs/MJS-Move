import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from './cn';
import { haptic } from './haptics';
import { Icon, type IconName } from './Icon';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
export type ButtonSize = 'sm' | 'md' | 'lg';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2';

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-white shadow-[0_1px_0_rgb(255_255_255/0.15)_inset] hover:bg-brand-hover active:bg-brand-active focus-visible:outline-brand',
  dark: 'bg-ink text-white hover:bg-ink-soft focus-visible:outline-ink',
  secondary:
    'border border-line-strong bg-surface text-ink shadow-card hover:border-ink/25 hover:bg-sunken/60 focus-visible:outline-ink',
  ghost: 'text-ink-soft hover:bg-ink/[0.05] hover:text-ink focus-visible:outline-ink',
  danger: 'bg-danger text-white hover:bg-danger-ink focus-visible:outline-danger',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 rounded-[10px] px-3 text-sm',
  md: 'h-11 rounded-field px-4 text-[0.9375rem]',
  lg: 'h-13 rounded-[14px] px-6 text-base',
};

const iconSizes: Record<ButtonSize, number> = { sm: 16, md: 18, lg: 20 };

/** Classes d'un bouton — pour styler un autre élément comme un bouton. */
export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', fullWidth = false): string {
  return cn(base, variants[variant], sizes[size], fullWidth && 'w-full');
}

interface CommonProps {
  /** Style visuel. `primary` = rouge MJS, à réserver à l'action principale de l'écran. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icône avant le libellé. */
  leftIcon?: IconName;
  /** Icône après le libellé. */
  rightIcon?: IconName;
  /** Occupe toute la largeur. */
  fullWidth?: boolean;
  children?: ReactNode;
}

export interface ButtonProps extends CommonProps, ButtonHTMLAttributes<HTMLButtonElement> {
  /** Affiche un spinner, désactive le bouton et pose `aria-busy`. */
  loading?: boolean;
  /** Vibration courte au clic (défaut : true pour primary/danger). */
  haptics?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Bouton du design system. `type="button"` par défaut (passer `type="submit"` dans un formulaire).
 * @example <Button leftIcon="plus" onClick={publish} loading={saving}>Publier</Button>
 */
export function Button({
  variant = 'primary',
  size = 'md',
  leftIcon,
  rightIcon,
  fullWidth,
  loading = false,
  haptics,
  disabled,
  className,
  children,
  onClick,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  const vibrate = haptics ?? (variant === 'primary' || variant === 'danger');
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (vibrate) haptic(8);
    onClick?.(e);
  };
  const is = iconSizes[size];
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonClasses(variant, size, fullWidth), className)}
      onClick={handleClick}
      {...rest}
    >
      {loading ? (
        <Spinner size={is} label={null} />
      ) : (
        leftIcon && <Icon name={leftIcon} size={is} />
      )}
      {children}
      {rightIcon && !loading && <Icon name={rightIcon} size={is} />}
    </button>
  );
}

export interface ButtonLinkProps extends CommonProps, Omit<LinkProps, 'children'> {}

/**
 * Lien de navigation (React Router) stylé comme un bouton.
 * @example <ButtonLink to="/offer" leftIcon="plus">Proposer un trajet</ButtonLink>
 */
export function ButtonLink({ variant = 'primary', size = 'md', leftIcon, rightIcon, fullWidth, className, children, ...rest }: ButtonLinkProps) {
  const is = iconSizes[size];
  return (
    <Link className={cn(buttonClasses(variant, size, fullWidth), className)} {...rest}>
      {leftIcon && <Icon name={leftIcon} size={is} />}
      {children}
      {rightIcon && <Icon name={rightIcon} size={is} />}
    </Link>
  );
}

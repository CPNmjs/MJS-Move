import { cn } from './cn';

export interface UserAvatarProps {
  /** Initiales déjà calculées (prioritaires). */
  initials?: string;
  /** Nom complet — sert à déduire les initiales et la teinte. */
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** `auto` = teinte neutre chaude déterministe ; `brand` = rouge MJS ; `ink` = anthracite. */
  tone?: 'auto' | 'brand' | 'ink';
  className?: string;
}

const sizes = {
  xs: 'size-6 text-[0.625rem]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
  xl: 'size-16 text-xl',
} as const;

/* Palette d'avatars : neutres chauds et champagne, contraste AA avec le texte. */
const PALETTE = [
  'bg-[#efe7da] text-[#5e4a2b]',
  'bg-[#e6e3de] text-[#3a3835]',
  'bg-[#e9e1e3] text-[#5b3a42]',
  'bg-[#e0e6e3] text-[#33483f]',
  'bg-[#e2e5ec] text-[#36415a]',
  'bg-[#f0e4dc] text-[#6a3f27]',
];

/** Calcule les initiales (2 lettres max) à partir d'un nom. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/[\s.-]+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Avatar circulaire à initiales (aucune photo n'est stockée). */
export function UserAvatar({ initials, name, size = 'md', tone = 'auto', className }: UserAvatarProps) {
  const text = (initials || (name ? initialsOf(name) : '?')).slice(0, 2).toUpperCase();
  const toneCls =
    tone === 'brand' ? 'bg-brand text-white' : tone === 'ink' ? 'bg-ink text-white' : PALETTE[hash(name ?? text) % PALETTE.length];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-wide ring-2 ring-surface',
        sizes[size],
        toneCls,
        className,
      )}
      role={name ? 'img' : undefined}
      aria-label={name}
      aria-hidden={name ? undefined : true}
    >
      <span aria-hidden>{text}</span>
    </span>
  );
}

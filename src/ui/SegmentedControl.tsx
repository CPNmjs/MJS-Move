import { useEffect, useRef, type KeyboardEvent } from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './Icon';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** Libellé accessible du groupe (obligatoire). */
  ariaLabel: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

/**
 * Choix exclusif compact (2–4 options), `role="radiogroup"`, flèches ←/→.
 * Robuste en largeur contrainte : ne déborde jamais de son conteneur, les libellés de plusieurs
 * mots passent sur 2 lignes, aucun libellé n'est tronqué ; si même le mot le plus long ne tient
 * pas, le groupe défile horizontalement (barre masquée) et garde l'option active visible.
 * @example <SegmentedControl ariaLabel="Période" options={[{value:'upcoming',label:'À venir'},{value:'past',label:'Passés'}]} value={p} onChange={setP} />
 */
export function SegmentedControl<T extends string>({ options, value, onChange, ariaLabel, size = 'md', fullWidth, className }: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const n = options.length;
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
    const opt = options[next];
    if (opt) {
      onChange(opt.value);
      refs.current[next]?.focus();
    }
  };
  // Option active hors de la zone visible (défilement de secours) → la ramener, sans faire défiler la page.
  const activeIndex = options.findIndex((o) => o.value === value);
  useEffect(() => {
    const root = rootRef.current;
    const btn = refs.current[activeIndex];
    if (!root || !btn || root.scrollWidth <= root.clientWidth) return;
    const left = btn.offsetLeft; // root est `relative` → offsetLeft relatif au groupe
    const right = left + btn.offsetWidth;
    if (left < root.scrollLeft) root.scrollLeft = left - 4;
    else if (right > root.scrollLeft + root.clientWidth) root.scrollLeft = right - root.clientWidth + 4;
  }, [activeIndex]);

  // En pleine largeur (taille md), si le groupe est étroit (< 22rem), l'icône passe au-dessus du libellé.
  const stackIcons = fullWidth && size === 'md';

  const group = (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        // Jamais plus large que son conteneur ; défilement horizontal discret (barre masquée) en dernier recours.
        'relative max-w-full overflow-x-auto overscroll-x-contain rounded-[12px] bg-sunken p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        fullWidth ? 'flex w-full' : cn('inline-flex align-middle', className),
      )}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => onChange(o.value)}
            className={cn(
              // Largeur mini = mot le plus long (jamais tronqué) ; un libellé de plusieurs mots passe sur 2 lignes si besoin.
              'inline-flex items-center justify-center gap-1.5 rounded-[9px] text-center font-medium leading-tight text-balance transition-[background-color,color,box-shadow] duration-150',
              fullWidth ? 'flex-1' : 'shrink',
              size === 'sm' ? 'min-h-8 px-2 py-1 text-[0.8125rem]' : 'min-h-9 px-3 py-1.5 text-sm',
              stackIcons && o.icon && '@max-[22rem]:flex-col @max-[22rem]:gap-0.5',
              active ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink',
            )}
          >
            {/* En petite taille pleine largeur très étroite, l'icône (décorative) s'efface pour laisser le libellé entier. */}
            {o.icon && <Icon name={o.icon} size={16} className={fullWidth && size === 'sm' ? '@max-[18rem]:hidden' : undefined} />}
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );

  // Pleine largeur : conteneur de requête (largeur imposée par le parent, contribution min-content nulle →
  // le groupe ne peut pas élargir une grille/flex parente ; il défile au pire).
  return fullWidth ? <div className={cn('@container w-full min-w-0', className)}>{group}</div> : group;
}

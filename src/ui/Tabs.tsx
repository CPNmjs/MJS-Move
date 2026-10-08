import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  /** Compteur affiché à droite du libellé (ex. demandes en attente). */
  count?: number;
}

export interface TabsProps<T extends string> {
  tabs: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  /** Préfixe d'id commun avec les `TabPanel` (défaut « tabs »). */
  idPrefix?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Onglets soulignés (`role="tablist"`, flèches ←/→, Début/Fin). Le contenu est rendu par `<TabPanel>`.
 * @example
 * <Tabs idPrefix="pay" tabs={[{id:'driver',label:'À recevoir'},{id:'passenger',label:'À régler'}]} value={tab} onChange={setTab} />
 * <TabPanel idPrefix="pay" id="driver" active={tab==='driver'}>…</TabPanel>
 */
export function Tabs<T extends string>({ tabs, value, onChange, idPrefix = 'tabs', ariaLabel, className }: TabsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = tabs.length;
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    const t = tabs[next];
    if (t) {
      onChange(t.id);
      refs.current[next]?.focus();
    }
  };
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('no-scrollbar flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t, i) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${idPrefix}-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${t.id}`}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative inline-flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-medium transition-colors',
              active ? 'text-ink' : 'text-muted hover:text-ink',
              "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors after:content-['']",
              active ? 'after:bg-brand' : 'after:bg-transparent',
            )}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className={cn('rounded-full px-1.5 py-px text-[0.6875rem] font-semibold tabular', active ? 'bg-ink text-white' : 'bg-sunken text-ink-soft')}>
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  idPrefix?: string;
  id: string;
  active: boolean;
  children: ReactNode;
  className?: string;
}

/** Panneau associé à un onglet ; non monté s'il est inactif. */
export function TabPanel({ idPrefix = 'tabs', id, active, children, className }: TabPanelProps) {
  if (!active) return null;
  return (
    <div role="tabpanel" id={`${idPrefix}-panel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} tabIndex={0} className={cn('animate-fade-in focus-visible:outline-none', className)}>
      {children}
    </div>
  );
}

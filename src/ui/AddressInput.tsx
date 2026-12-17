import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Address } from '@/domain/types';
import { cn } from './cn';
import { describedBy, Field, inputClasses } from './Field';
import { Icon } from './Icon';
import { Spinner } from './Spinner';

export interface AddressInputProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  hideLabel?: boolean;
  /** Adresse sélectionnée (ou null). */
  value: Address | null;
  /** Appelé à la sélection d'une suggestion, ou avec `null` quand l'utilisateur modifie / efface le texte. */
  onChange: (address: Address | null) => void;
  /**
   * Fonction de recherche injectée (ex. `geoService.searchAddress`). Doit respecter le `signal` d'annulation.
   * Le composant ne dépend pas du backend.
   */
  search: (query: string, signal: AbortSignal) => Promise<Address[]>;
  placeholder?: string;
  /** Délai de debounce (ms, défaut 300). */
  debounceMs?: number;
  /** Nombre de caractères minimum avant recherche (défaut 3). */
  minChars?: number;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  /** Suggestions rapides affichées quand le champ est vide (ex. domicile, MJS). */
  quickPicks?: ReadonlyArray<{ label: string; address: Address; icon?: 'home' | 'flag' | 'map-pin' }>;
}

/**
 * Saisie d'adresse avec autocomplétion (pattern ARIA combobox) : debounce, annulation des requêtes obsolètes,
 * navigation ↑/↓, Entrée pour choisir, Échap pour fermer.
 * @example <AddressInput label="Adresse du domicile" value={addr} onChange={setAddr} search={geoService.searchAddress} />
 */
export function AddressInput({
  label,
  hint,
  error,
  hideLabel,
  value,
  onChange,
  search,
  placeholder = 'Numéro, rue, commune…',
  debounceMs = 300,
  minChars = 3,
  required,
  disabled,
  autoFocus,
  id,
  quickPicks,
}: AddressInputProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const listId = `${fieldId}-listbox`;
  const [query, setQuery] = useState(value?.label ?? '');
  const [results, setResults] = useState<Address[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const [dirty, setDirty] = useState(false);
  const searchRef = useRef(search);
  searchRef.current = search;
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Valeur externe → texte affiché
  useEffect(() => {
    if (value && value.label !== query) setQuery(value.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Recherche debounced + annulation
  useEffect(() => {
    if (!dirty) return;
    const q = query.trim();
    if (q.length < minChars) {
      setResults([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      setLoading(true);
      setFailed(false);
      searchRef
        .current(q, ctrl.signal)
        .then((r) => {
          if (ctrl.signal.aborted) return;
          setResults(r);
          setActive(r.length > 0 ? 0 : -1);
          setOpen(true);
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          setResults([]);
          setFailed(true);
          setOpen(true);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, debounceMs);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [query, dirty, minChars, debounceMs]);

  // Fermeture au clic extérieur
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const showQuick = Boolean(quickPicks?.length) && query.trim().length === 0;
  const items: Address[] = showQuick ? (quickPicks ?? []).map((q) => q.address) : results;

  const select = (a: Address) => {
    onChange(a);
    setQuery(a.label);
    setDirty(false);
    setOpen(false);
    setResults([]);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => (items.length ? (i + 1) % items.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (items.length ? (i - 1 + items.length) % items.length : -1));
    } else if (e.key === 'Enter') {
      const a = active >= 0 ? items[active] : undefined;
      if (open && a) {
        e.preventDefault();
        select(a);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
      }
    }
  };

  const expanded = open && (items.length > 0 || failed || (!loading && dirty && query.trim().length >= minChars));

  // Amène la liste dans la zone visible (petits écrans, clavier ouvert).
  useEffect(() => {
    if (expanded) listRef.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded, items.length]);

  const activeId = expanded && active >= 0 ? `${fieldId}-opt-${active}` : undefined;

  return (
    <Field id={fieldId} label={label} hint={hint} error={error} required={required} hideLabel={hideLabel}>
      <div ref={containerRef} className="relative">
        <Icon name="map-pin" size={18} className={cn('pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2', value ? 'text-ink' : 'text-muted')} />
        <input
          id={fieldId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setDirty(true);
            setOpen(true);
            if (value) onChange(null);
          }}
          onFocus={() => {
            if (showQuick || results.length) setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className={inputClasses({ invalid: Boolean(error), hasLeft: true, hasRight: true })}
        />
        <div className="absolute inset-y-0 right-1.5 flex items-center">
          {loading ? (
            <span className="px-2.5 text-muted">
              <Spinner size={18} label="Recherche en cours" />
            </span>
          ) : value ? (
            <span className="px-2.5 text-success" aria-hidden>
              <Icon name="check" size={18} strokeWidth={2.25} />
            </span>
          ) : query ? (
            <button
              type="button"
              className="inline-flex size-9 items-center justify-center rounded-[10px] text-muted hover:bg-ink/5 hover:text-ink"
              aria-label="Effacer l'adresse"
              onClick={() => {
                setQuery('');
                setResults([]);
                setDirty(false);
                onChange(null);
              }}
            >
              <Icon name="x" size={18} />
            </button>
          ) : null}
        </div>

        {expanded && (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Suggestions d'adresses"
            className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 scroll-mb-3 overflow-auto rounded-[14px] border border-line bg-surface p-1.5 shadow-pop animate-scale-in"
          >
            {items.map((a, i) => {
              const quick = showQuick ? quickPicks?.[i] : undefined;
              return (
                <li
                  key={`${a.label}-${i}`}
                  id={`${fieldId}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => select(a)}
                  onMouseEnter={() => setActive(i)}
                  className={cn('flex cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5', i === active ? 'bg-sunken' : '')}
                >
                  <Icon name={quick?.icon ?? 'map-pin'} size={18} className="mt-0.5 text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{quick ? quick.label : a.label}</span>
                    <span className="block truncate text-xs text-muted">{quick ? a.label : `${a.postcode} ${a.city}`}</span>
                  </span>
                </li>
              );
            })}
            {!showQuick && items.length === 0 && (
              <li role="presentation" className="px-3 py-3 text-sm text-muted">
                {failed ? 'Recherche d’adresse indisponible. Vérifiez votre connexion et réessayez.' : 'Aucune adresse trouvée. Précisez le numéro et la commune.'}
              </li>
            )}
          </ul>
        )}
      </div>
    </Field>
  );
}

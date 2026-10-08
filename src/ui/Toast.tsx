import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppError } from '@/services/contracts';
import { cn } from './cn';
import { haptic } from './haptics';
import { Icon, type IconName } from './Icon';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  title: string;
  message?: string;
  tone?: ToastTone;
  /** Durée d'affichage en ms (défaut 4000, 6000 pour les erreurs). */
  duration?: number;
}

interface ToastItem extends Required<Omit<ToastOptions, 'message'>> {
  id: number;
  message?: string;
}

export interface ToastApi {
  show: (opts: ToastOptions) => void;
  success: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
  warning: (title: string, message?: string) => void;
  /** Accepte une chaîne ou une erreur (AppError → message métier, sinon message générique). */
  error: (errorOrTitle: unknown, message?: string) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Message FR lisible pour une erreur quelconque. */
export function errorMessage(err: unknown): string {
  if (err instanceof AppError) return err.message;
  if (typeof err === 'string') return err;
  if (err instanceof Error && /network|fetch|offline/i.test(err.message)) return 'Connexion impossible. Vérifiez votre réseau.';
  return 'Une erreur inattendue est survenue. Réessayez.';
}

const toneStyle: Record<ToastTone, { icon: IconName; cls: string }> = {
  success: { icon: 'check', cls: 'text-success bg-success-soft' },
  error: { icon: 'alert', cls: 'text-danger bg-danger-soft' },
  warning: { icon: 'alert', cls: 'text-warning bg-warning-soft' },
  info: { icon: 'info', cls: 'text-info bg-info-soft' },
};

/** Fournit `useToast()` et affiche la pile de toasts (au-dessus de la nav mobile, en haut à droite sur desktop). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) window.clearTimeout(t);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (opts: ToastOptions) => {
      const id = ++seq.current;
      const tone = opts.tone ?? 'info';
      const duration = opts.duration ?? (tone === 'error' ? 6000 : 4000);
      setItems((list) => [...list.slice(-2), { id, title: opts.title, message: opts.message, tone, duration }]);
      if (tone === 'error') haptic([20, 40, 20]);
      timers.current.set(id, window.setTimeout(() => dismiss(id), duration));
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, message) => show({ title, message, tone: 'success' }),
      info: (title, message) => show({ title, message, tone: 'info' }),
      warning: (title, message) => show({ title, message, tone: 'warning' }),
      error: (e, message) =>
        typeof e === 'string' ? show({ title: e, message, tone: 'error' }) : show({ title: errorMessage(e), message, tone: 'error' }),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-nav-h)+var(--safe-bottom)+0.75rem)] z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-auto lg:left-auto lg:right-6 lg:top-6 lg:items-end lg:px-0"
      >
        {items.map((t) => {
          const s = toneStyle[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-[14px] border border-line bg-surface p-3.5 shadow-pop animate-slide-up"
            >
              <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full', s.cls)}>
                <Icon name={s.icon} size={17} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm font-medium text-ink">{t.title}</p>
                {t.message && <p className="mt-0.5 text-sm text-muted">{t.message}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="-m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted hover:bg-ink/5 hover:text-ink"
                aria-label="Fermer la notification"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Accès aux toasts.
 * @example const toast = useToast(); try { … ; toast.success('Demande envoyée') } catch (e) { toast.error(e) }
 */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast doit être utilisé sous <ToastProvider>');
  return ctx;
}

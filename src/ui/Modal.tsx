import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from './cn';
import { IconButton } from './IconButton';

export interface ModalProps {
  open: boolean;
  /** Appelé sur Échap, clic sur le fond ou bouton fermer. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Pied (boutons). Sur mobile, empilés en pleine largeur. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Empêche la fermeture par Échap / fond (ex. pendant une sauvegarde). */
  dismissible?: boolean;
  /** Rôle ARIA (défaut `dialog` ; `alertdialog` pour une confirmation). */
  role?: 'dialog' | 'alertdialog';
}

const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' } as const;

/**
 * Fenêtre modale basée sur `<dialog>` natif (piège de focus, Échap, inert du reste de la page).
 * Feuille ancrée en bas sur mobile, centrée sur desktop.
 */
export function Modal({ open, onClose, title, description, children, footer, size = 'md', dismissible = true, role = 'dialog' }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  // Bloque le scroll de la page sous la modale
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
      className={cn(
        'm-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-visible bg-transparent p-0 text-ink backdrop:bg-transparent',
        'sm:m-auto',
        widths[size],
      )}
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col rounded-t-[20px] bg-surface shadow-pop animate-slide-up sm:rounded-[20px] sm:animate-scale-in">
          <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <header className="flex items-start gap-3 px-5 pb-2 pt-4 sm:px-6 sm:pt-6">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-lg font-semibold tracking-tight">
                {title}
              </h2>
              {description && (
                <p id={descId} className="mt-1 text-sm text-muted">
                  {description}
                </p>
              )}
            </div>
            {dismissible && <IconButton icon="x" label="Fermer" size="sm" onClick={onClose} className="-mr-1.5 -mt-1" />}
          </header>
          {children && <div className="overflow-y-auto px-5 py-2 sm:px-6">{children}</div>}
          {footer && (
            <footer className="flex flex-col-reverse gap-2 px-5 pb-[calc(1.25rem+var(--safe-bottom))] pt-4 sm:flex-row sm:justify-end sm:px-6 sm:pb-6 [&>*]:w-full sm:[&>*]:w-auto">
              {footer}
            </footer>
          )}
          {!footer && <div className="pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-6" />}
        </div>
      )}
    </dialog>
  );
}

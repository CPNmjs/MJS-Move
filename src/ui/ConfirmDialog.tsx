import { useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  /** Conséquences de l'action, en clair. */
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` pour une action destructive / irréversible. */
  tone?: 'primary' | 'danger' | 'dark';
  /**
   * Action confirmée. Si elle renvoie une promesse, le bouton affiche un chargement pendant son exécution.
   * C'est à l'appelant de fermer la boîte (`open=false`) en cas de succès et d'afficher l'erreur (toast) sinon.
   */
  onConfirm: () => void | Promise<void>;
  /** Fermeture sans action (Annuler, Échap, fond). */
  onCancel: () => void;
  /** Contenu additionnel (ex. récapitulatif). */
  children?: ReactNode;
}

/**
 * Confirmation d'une action importante (annuler un trajet, clôturer, marquer reçu…).
 * @example
 * <ConfirmDialog open={ask} tone="danger" title="Annuler ce trajet ?" message="Les passagers seront prévenus."
 *   confirmLabel="Annuler le trajet" onConfirm={async () => { await rideService.cancelRide(id); setAsk(false); }} onCancel={() => setAsk(false)} />
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  tone = 'primary',
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } catch {
      /* l'appelant affiche l'erreur */
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      description={message}
      size="sm"
      role="alertdialog"
      dismissible={!busy}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={run} loading={busy} autoFocus>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

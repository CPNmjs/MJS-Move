/**
 * Petits composants d'état partagés par les écrans passager (accueil, recherche, détail).
 */
import type { ReactNode } from 'react';
import { Button, EmptyState, Icon, errorMessage } from '@/ui';
import { useOnlineStatus } from './useAsyncData';

/** Bandeau discret affiché quand l'appareil est hors connexion (§46 perte de connexion). */
export function OfflineNotice() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div role="status" className="mb-4 flex items-start gap-2.5 rounded-card border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-ink animate-fade-in">
      <Icon name="alert" size={18} className="mt-px shrink-0" />
      <p>
        <strong className="font-semibold">Vous êtes hors connexion.</strong> Les informations affichées peuvent ne pas être à jour ; les
        demandes de place nécessitent une connexion.
      </p>
    </div>
  );
}

/** État d'erreur de chargement avec action « Réessayer ». */
export function LoadErrorState({ error, onRetry, title = 'Chargement impossible' }: { error: unknown; onRetry: () => void; title?: string }) {
  return (
    <EmptyState
      icon="alert"
      title={title}
      description={errorMessage(error)}
      action={
        <Button variant="secondary" leftIcon="repeat" onClick={onRetry}>
          Réessayer
        </Button>
      }
    />
  );
}

/** Message d'alerte en ligne (erreur métier persistante, ex. trajet complet). */
export function InlineAlert({ tone = 'danger', children }: { tone?: 'danger' | 'warning' | 'info'; children: ReactNode }) {
  const cls = {
    danger: 'border-danger/25 bg-danger-soft text-danger-ink',
    warning: 'border-warning/30 bg-warning-soft text-warning-ink',
    info: 'border-info/25 bg-info-soft text-info-ink',
  }[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3 text-sm ${cls}`}>
      <Icon name={tone === 'info' ? 'info' : 'alert'} size={17} className="mt-px shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

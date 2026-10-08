import { useState } from 'react';
import { authService } from '@/services';
import type { UserPrivate } from '@/domain/types';
import { Button, ButtonLink, Card, Icon, MjsLogo, useToast } from '@/ui';

/**
 * Écran plein affiché aux comptes inactifs (`active === false`) en attente de validation par un ADMIN.
 * La session étant temps réel (onSnapshot sur users/{uid}), l'activation fait disparaître l'écran automatiquement.
 */
export function PendingActivationScreen({ user }: { user: UserPrivate }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    setBusy(true);
    try {
      await authService.signOut();
    } catch (e) {
      toast.error(e);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-center px-5 pb-4 pt-[calc(1.25rem+var(--safe-top))] lg:justify-start lg:px-10">
        <MjsLogo variant="compact" />
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-col px-5 pb-[calc(2rem+var(--safe-bottom))] pt-6 sm:px-8 lg:pt-16" aria-live="polite">
        <div className="animate-slide-up text-center">
          <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-gold-soft text-gold-ink">
            <Icon name="clock" size={26} />
          </span>
          <p className="brand-caps mt-6 text-[0.6875rem] text-muted">Compte en attente</p>
          <h1 className="mt-2 font-display text-[1.625rem] font-semibold leading-tight tracking-tight text-ink">
            Votre compte doit être validé
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[0.9375rem] leading-relaxed text-muted">
            Bonjour {user.firstName}, votre inscription est bien enregistrée. Un administrateur MJS doit encore valider votre compte avant
            que vous puissiez rechercher ou proposer des trajets.
          </p>
        </div>

        <Card className="mt-8 space-y-4 text-sm leading-relaxed text-ink-soft">
          <div className="flex gap-3">
            <Icon name="repeat" size={18} className="mt-0.5 shrink-0 text-muted" />
            <p>Cette page se mettra à jour automatiquement dès la validation. Vous pouvez aussi revenir plus tard.</p>
          </div>
          <div className="flex gap-3">
            <Icon name="users" size={18} className="mt-0.5 shrink-0 text-muted" />
            <p>Si l'attente se prolonge, contactez le service RH ou IT de la Manufacture.</p>
          </div>
          <div className="flex gap-3">
            <Icon name="mail" size={18} className="mt-0.5 shrink-0 text-muted" />
            <p>
              Compte : <span className="font-medium text-ink">{user.email}</span>
            </p>
          </div>
        </Card>

        {!user.homeAddress && (
          <Card tone="sunken" className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">Gagnez du temps</p>
              <p className="text-sm text-muted">Renseignez dès maintenant votre adresse de domicile.</p>
            </div>
            <ButtonLink to="/onboarding" variant="dark" leftIcon="map-pin">
              Compléter mon adresse
            </ButtonLink>
          </Card>
        )}

        <div className="mt-8 flex justify-center">
          <Button variant="ghost" leftIcon="logout" onClick={logout} loading={busy}>
            Se déconnecter
          </Button>
        </div>
      </main>
    </div>
  );
}

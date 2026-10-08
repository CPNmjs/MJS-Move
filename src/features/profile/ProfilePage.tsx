import { useEffect, useRef, useState } from 'react';
import { Link, useBlocker } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { formatDate } from '@/domain/format';
import { authService } from '@/services';
import { Badge, Button, Card, ConfirmDialog, Icon, PageHeader, useToast, UserAvatar } from '@/ui';
import { APP_VERSION } from './appVersion';
import { HomeAddressSection, PersonalInfoSection, VehicleSection } from './ProfileSections';

type SectionKey = 'info' | 'home' | 'vehicle';

/**
 * Profil : informations personnelles, domicile, véhicule (formulaires indépendants avec état modifié / enregistré),
 * compte (administration, mot de passe, déconnexion) et version.
 * Desktop : formulaires à gauche, carte d'identité + compte en colonne latérale.
 */
export default function ProfilePage() {
  const user = useCurrentUser();
  const [dirty, setDirty] = useState<Record<SectionKey, boolean>>({ info: false, home: false, vehicle: false });
  const anyDirty = dirty.info || dirty.home || dirty.vehicle;
  const leavingRef = useRef(false);

  // Callbacks stables par section (setDirty est stable : pas de ré-émission à chaque rendu).
  const [handlers] = useState(() => {
    const report = (key: SectionKey) => (d: boolean) => setDirty((x) => (x[key] === d ? x : { ...x, [key]: d }));
    return { info: report('info'), home: report('home'), vehicle: report('vehicle') };
  });

  // Protection contre la perte de saisie : navigation interne et fermeture d'onglet.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => anyDirty && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyDirty]);

  return (
    <>
      <PageHeader eyebrow="Mon compte" title="Profil" subtitle="Vos informations, votre domicile et votre véhicule." />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8">
        <div className="lg:col-start-2 lg:row-start-1">
          <IdentityCard />
        </div>

        <div className="flex flex-col gap-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <PersonalInfoSection user={user} onDirtyChange={handlers.info} />
          <HomeAddressSection user={user} onDirtyChange={handlers.home} />
          <VehicleSection user={user} onDirtyChange={handlers.vehicle} />
        </div>

        <div className="lg:sticky lg:top-10 lg:col-start-2 lg:row-start-2">
          <AccountCard
            onLeaving={(leaving) => {
              leavingRef.current = leaving;
            }}
          />
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="Quitter sans enregistrer ?"
        message="Vos modifications non enregistrées seront perdues."
        confirmLabel="Quitter"
        cancelLabel="Rester sur la page"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </>
  );
}

function IdentityCard() {
  const user = useCurrentUser();
  const fullName = `${user.firstName} ${user.lastName}`.trim();
  return (
    <Card padding="lg" className="flex items-center gap-4 lg:flex-col lg:items-start">
      <UserAvatar name={fullName} size="xl" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-lg font-semibold tracking-tight text-ink">{fullName}</p>
        <p className="truncate text-sm text-muted">{user.email}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {user.role === 'ADMIN' && (
            <Badge tone="ink" icon="shield">
              Administrateur
            </Badge>
          )}
          {user.homeAddress && (
            <Badge tone="neutral" icon="map-pin">
              {user.homeAddress.city}
            </Badge>
          )}
          {user.vehicle.label && (
            <Badge tone="gold" icon="car">
              {user.vehicle.label}
            </Badge>
          )}
        </div>
        {!Number.isNaN(user.createdAt.getTime()) && (
          <p className="mt-3 text-xs text-muted">Membre depuis le {formatDate(user.createdAt, { long: true })}</p>
        )}
      </div>
    </Card>
  );
}

function AccountCard({ onLeaving }: { onLeaving: (leaving: boolean) => void }) {
  const user = useCurrentUser();
  const toast = useToast();
  const [askLogout, setAskLogout] = useState(false);
  const [askReset, setAskReset] = useState(false);

  const rowCls =
    'flex w-full items-center gap-3 rounded-[12px] px-3 py-3 text-left text-[0.9375rem] font-medium text-ink transition-colors hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-ink';

  return (
    <Card padding="sm" as="section" aria-label="Compte">
      <h2 className="brand-caps px-3 pb-1 pt-2 text-[0.625rem] text-muted">Compte</h2>
      <ul className="flex flex-col">
        {user.role === 'ADMIN' && (
          <li>
            <Link to="/admin" className={rowCls}>
              <Icon name="shield" size={19} className="text-muted" />
              <span className="flex-1">Administration</span>
              <Icon name="chevron-right" size={18} className="text-faint" />
            </Link>
          </li>
        )}
        <li>
          <button type="button" className={rowCls} onClick={() => setAskReset(true)}>
            <Icon name="lock" size={19} className="text-muted" />
            <span className="flex-1">Changer mon mot de passe</span>
            <Icon name="chevron-right" size={18} className="text-faint" />
          </button>
        </li>
      </ul>

      <div className="mt-2 border-t border-line px-1 pb-1 pt-3">
        <Button variant="secondary" fullWidth leftIcon="logout" onClick={() => setAskLogout(true)}>
          Se déconnecter
        </Button>
        <p className="mt-3 text-center text-xs text-muted tabular">
          MJS Move · version {APP_VERSION}
        </p>
      </div>

      <ConfirmDialog
        open={askReset}
        title="Changer de mot de passe ?"
        message={`Un lien de réinitialisation sera envoyé à ${user.email}.`}
        confirmLabel="Envoyer le lien"
        tone="dark"
        onCancel={() => setAskReset(false)}
        onConfirm={async () => {
          try {
            await authService.sendPasswordReset(user.email);
            setAskReset(false);
            toast.success('E-mail envoyé', 'Suivez le lien reçu pour choisir un nouveau mot de passe.');
          } catch (e) {
            toast.error(e);
          }
        }}
      />

      <ConfirmDialog
        open={askLogout}
        title="Se déconnecter ?"
        message="Vous devrez saisir à nouveau vos identifiants pour accéder à MJS Move."
        confirmLabel="Se déconnecter"
        tone="dark"
        onCancel={() => setAskLogout(false)}
        onConfirm={async () => {
          try {
            onLeaving(true);
            await authService.signOut();
          } catch (e) {
            onLeaving(false);
            toast.error(e);
            setAskLogout(false);
          }
        }}
      />
    </Card>
  );
}

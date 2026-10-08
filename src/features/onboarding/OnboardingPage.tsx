import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import type { Address, VehicleProfile } from '@/domain/types';
import { geoService, profileService } from '@/services';
import { AddressInput, Button, Card, Icon, useToast, WizardSteps } from '@/ui';
import { hasErrors, normalizeVehicle, sameVehicle, validateVehicle, type VehicleErrors } from '@/features/auth/validation';
import { VehicleFields } from '@/features/profile/VehicleFields';

const STEPS = [
  { id: 'home', label: 'Votre domicile' },
  { id: 'vehicle', label: 'Profil conducteur' },
] as const;

const searchAddress = (q: string, signal: AbortSignal) => geoService.searchAddress(q, signal);

/**
 * Premier paramétrage (FocusLayout, sans navigation) :
 * 1. adresse de domicile OBLIGATOIRE (enregistrée immédiatement) ;
 * 2. profil conducteur facultatif (peut être passé).
 * La page n'est pas sous RequireOnboarding : on quitte explicitement vers « / » à la fin.
 */
export default function OnboardingPage() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState(user.homeAddress ? 1 : 0);

  const [address, setAddress] = useState<Address | null>(user.homeAddress);
  const [addressError, setAddressError] = useState<string | undefined>();
  const [savingAddress, setSavingAddress] = useState(false);

  const [vehicle, setVehicle] = useState<VehicleProfile>(user.vehicle);
  const [vehicleErrors, setVehicleErrors] = useState<VehicleErrors>({});
  const [savingVehicle, setSavingVehicle] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const goTo = (i: number) => {
    setStep(i);
    // Déplace le focus sur le titre de l'étape (lecteurs d'écran) après le rendu.
    window.requestAnimationFrame(() => headingRef.current?.focus());
  };

  const finish = (withVehicle: boolean) => {
    toast.success(
      `Bienvenue, ${user.firstName} !`,
      withVehicle ? 'Votre profil conducteur est prêt.' : 'Vous pourrez compléter votre véhicule à tout moment depuis votre profil.',
    );
    navigate('/', { replace: true });
  };

  const submitAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (!address) {
      setAddressError('Choisissez votre adresse dans la liste de suggestions.');
      return;
    }
    if (user.homeAddress && user.homeAddress.label === address.label) {
      goTo(1);
      return;
    }
    setSavingAddress(true);
    try {
      await profileService.setHomeAddress(address);
      goTo(1);
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingAddress(false);
    }
  };

  const submitVehicle = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateVehicle(vehicle);
    setVehicleErrors(errs);
    if (hasErrors(errs)) return;
    setSavingVehicle(true);
    try {
      if (!sameVehicle(vehicle, user.vehicle)) await profileService.updateVehicle(normalizeVehicle(vehicle));
      finish(true);
    } catch (err) {
      toast.error(err);
      setSavingVehicle(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-8">
        <p className="brand-caps mb-2 text-[0.6875rem] text-muted">Premiers pas</p>
        <h1 className="font-display text-[1.625rem] font-semibold leading-tight tracking-tight text-ink lg:text-3xl">
          Bienvenue, {user.firstName}
        </h1>
        <p className="mt-1.5 text-[0.9375rem] text-muted">Deux minutes pour configurer MJS Move et trouver vos collègues sur la route.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-8">
        <WizardSteps steps={STEPS} current={step} onStepClick={goTo} className="lg:pt-1" />

        {step === 0 ? (
          <form noValidate onSubmit={submitAddress} className="flex flex-col gap-5 animate-fade-in" key="home">
            <div>
              <h2 ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold tracking-tight text-ink outline-none">
                Où habitez-vous ?
              </h2>
              <p className="mt-1 text-sm text-muted">
                Votre domicile sert de point de départ par défaut et permet de vous proposer les trajets les plus proches.
              </p>
            </div>

            <Card padding="md" className="flex flex-col gap-4">
              <AddressInput
                label="Adresse du domicile"
                required
                autoFocus
                value={address}
                onChange={(a) => {
                  setAddress(a);
                  if (a) setAddressError(undefined);
                }}
                search={searchAddress}
                error={addressError}
                hint="Saisissez le numéro, la rue et la commune, puis choisissez une suggestion."
              />
              {address && (
                <div className="flex items-center gap-3 rounded-field bg-sunken px-3.5 py-3 text-sm animate-fade-in">
                  <Icon name="users" size={18} className="shrink-0 text-muted" />
                  <p className="text-ink-soft">
                    Vos collègues verront uniquement : <strong className="font-semibold text-ink">{address.city}</strong>
                  </p>
                </div>
              )}
            </Card>

            <PrivacyNote />

            <div className="flex justify-end">
              <Button type="submit" size="lg" loading={savingAddress} rightIcon="arrow-right" className="w-full sm:w-auto">
                Continuer
              </Button>
            </div>
          </form>
        ) : (
          <form noValidate onSubmit={submitVehicle} className="flex flex-col gap-5 animate-fade-in" key="vehicle">
            <div>
              <h2 ref={headingRef} tabIndex={-1} className="font-display text-lg font-semibold tracking-tight text-ink outline-none">
                Vous conduisez parfois ?
              </h2>
              <p className="mt-1 text-sm text-muted">
                Facultatif. Ces informations permettent de calculer un partage des frais juste lorsque vous proposez un trajet.
                Vous pourrez les modifier à tout moment.
              </p>
            </div>

            <Card padding="md">
              <VehicleFields value={vehicle} onChange={setVehicle} errors={vehicleErrors} disabled={savingVehicle} />
            </Card>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Button variant="ghost" onClick={() => finish(false)} disabled={savingVehicle}>
                Passer cette étape
              </Button>
              <Button type="submit" size="lg" loading={savingVehicle} rightIcon="check" className="w-full sm:w-auto">
                Enregistrer et commencer
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function PrivacyNote() {
  return (
    <div className="flex gap-3 rounded-card border border-line bg-gold-soft/50 p-4">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-gold-ink shadow-card">
        <Icon name="lock" size={18} />
      </span>
      <div className="text-sm">
        <p className="font-medium text-ink">Votre adresse reste privée</p>
        <p className="mt-0.5 leading-relaxed text-ink-soft">
          Seule votre <strong className="font-medium">commune</strong> est visible de vos collègues. L'adresse exacte sert uniquement au
          calcul des distances ; le point de départ de vos trajets est arrondi à une centaine de mètres.
        </p>
      </div>
    </div>
  );
}

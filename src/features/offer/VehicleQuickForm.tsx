import { useState, type FormEvent } from 'react';
import type { VehicleProfile } from '@/domain/types';
import { profileService } from '@/services';
import { Button, ButtonLink, Card, Icon, MoneyField, NumberField, useToast } from '@/ui';
import { ParkingCapHint } from '@/features/profile/ParkingCapHint';
import { useParkingCap } from '@/features/profile/useParkingCap';

export interface VehicleQuickFormProps {
  vehicle: VehicleProfile;
  /** Appelé avec le profil enregistré. */
  onSaved: (vehicle: VehicleProfile) => void;
}

/**
 * Blocage « consommation manquante » (§46) : formulaire rapide pour compléter le véhicule
 * sans quitter l'assistant (consommation obligatoire, places et parking facultatifs).
 */
export function VehicleQuickForm({ vehicle, onSaved }: VehicleQuickFormProps) {
  const toast = useToast();
  const [consumption, setConsumption] = useState<number | null>(vehicle.consumptionLPer100);
  const [maxPassengers, setMaxPassengers] = useState<number | null>(vehicle.maxPassengers);
  const [parking, setParking] = useState<number | null>(vehicle.annualParkingCostCents);
  const parkingCap = useParkingCap();
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const consumptionError =
    consumption === null || !(consumption > 0) ? 'Indiquez la consommation moyenne (ex. 6,5).' : consumption > 30 ? 'Valeur trop élevée.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (consumptionError) return;
    const next: VehicleProfile = {
      ...vehicle,
      consumptionLPer100: consumption,
      maxPassengers: maxPassengers !== null && maxPassengers > 0 ? maxPassengers : null,
      annualParkingCostCents: parking !== null && parking > 0 ? parking : null,
    };
    setSaving(true);
    try {
      await profileService.updateVehicle(next);
      toast.success('Véhicule enregistré');
      onSaved(next);
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card padding="lg" className="max-w-xl">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
          <Icon name="car" size={20} />
        </span>
        <div>
          <h2 className="font-display text-lg font-semibold text-ink">Complétez votre véhicule</h2>
          <p className="mt-1 text-sm text-muted">
            La consommation de votre véhicule est nécessaire pour calculer le coût du carburant. Sans elle, le trajet ne peut pas être publié.
          </p>
        </div>
      </div>
      <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
        <NumberField
          label="Consommation moyenne"
          unit="L/100 km"
          decimals={1}
          value={consumption}
          onChange={setConsumption}
          min={0}
          required
          error={submitted ? consumptionError : undefined}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label="Places passagers" value={maxPassengers} onChange={setMaxPassengers} min={1} max={8} stepper />
          <div>
            <MoneyField label="Parking annuel" valueCents={parking} onChangeCents={setParking} minCents={0} hint="Facultatif" />
            <ParkingCapHint capCents={parkingCap} valueCents={parking} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <Button type="submit" loading={saving} leftIcon="check">
            Enregistrer et continuer
          </Button>
          <ButtonLink to="/profile" variant="ghost">
            Ouvrir mon profil
          </ButtonLink>
        </div>
      </form>
    </Card>
  );
}

import type { VehicleProfile } from '@/domain/types';
import { MoneyField, NumberField, TextField } from '@/ui';
import { MAX_PASSENGERS, type VehicleErrors } from '@/features/auth/validation';
import { ParkingCapHint } from './ParkingCapHint';
import { useParkingCap } from './useParkingCap';

export interface VehicleFieldsProps {
  value: VehicleProfile;
  onChange: (next: VehicleProfile) => void;
  errors?: VehicleErrors;
  disabled?: boolean;
}

/** Champs du profil conducteur, partagés entre l'onboarding et le profil. Tous facultatifs. */
export function VehicleFields({ value, onChange, errors = {}, disabled }: VehicleFieldsProps) {
  const set = <K extends keyof VehicleProfile>(key: K, v: VehicleProfile[K]) => onChange({ ...value, [key]: v });
  const parkingCap = useParkingCap();
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <TextField
        label="Véhicule"
        placeholder="Ex. Peugeot 308"
        hint="Marque et modèle, facultatif — visible des collègues."
        autoComplete="off"
        leftIcon="car"
        maxLength={60}
        value={value.label ?? ''}
        error={errors.label}
        disabled={disabled}
        onChange={(e) => set('label', e.target.value)}
        containerClassName="sm:col-span-2"
      />
      <NumberField
        label="Consommation moyenne"
        unit="L/100 km"
        decimals={1}
        min={0}
        placeholder="6,5"
        hint="Sert au calcul des frais de carburant."
        value={value.consumptionLPer100}
        error={errors.consumptionLPer100}
        disabled={disabled}
        onChange={(v) => set('consumptionLPer100', v)}
      />
      <NumberField
        label="Places passagers"
        stepper
        min={1}
        max={MAX_PASSENGERS}
        placeholder="—"
        hint="Nombre maximum proposé par trajet."
        value={value.maxPassengers}
        error={errors.maxPassengers}
        disabled={disabled}
        onChange={(v) => set('maxPassengers', v)}
      />
      <div className="sm:col-span-2">
        <MoneyField
          label="Coût annuel du parking"
          placeholder="1200"
          hint="Réparti sur les jours travaillés pour obtenir un coût journalier. Indiquez 0 si votre parking est gratuit."
          minCents={0}
          valueCents={value.annualParkingCostCents}
          error={errors.annualParkingCostCents}
          disabled={disabled}
          onChangeCents={(v) => set('annualParkingCostCents', v)}
        />
        <ParkingCapHint capCents={parkingCap} valueCents={value.annualParkingCostCents} />
      </div>
    </div>
  );
}

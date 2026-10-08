/**
 * Administration > Paramètres tarifaires (§12, §21, §31, §51).
 * Les valeurs viennent de `appSettings/global` (jamais codées en dur). Les calculs d'aperçu passent par
 * `@/domain/pricing` (via adminModel). Les trajets déjà publiés gardent leur snapshot figé.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { formatDate, formatFuelPrice, formatMoney, plural } from '@/domain/format';
import { geoService, settingsService, type AppSettings, type RoundingRule } from '@/services';
import {
  AddressInput,
  AdminSettingField,
  Button,
  Card,
  EmptyState,
  Icon,
  MoneyField,
  NumberField,
  PageHeader,
  SegmentedControl,
  SkeletonCard,
  Toggle,
  useToast,
} from '@/ui';
import {
  draftFromSettings,
  EXAMPLE_TRIP,
  isFieldModified,
  MAX_PARKING_CAP_CENTS,
  previewExample,
  previewWorkingDays,
  ROUNDING_LABEL,
  ROUNDING_RULES,
  settingsPatch,
  validateSettings,
  workingDaysFormula,
  type SettingsDraft,
  type SettingsErrors,
  type SettingsKey,
} from './adminModel';

const MODE_OPTIONS = [
  { value: 'COMPUTED', label: 'Calculé' },
  { value: 'MANUAL', label: 'Manuel' },
] as const;

const ROUNDING_OPTIONS = ROUNDING_RULES.map((value) => ({ value, label: ROUNDING_LABEL[value] }));

/** « À 0.05 CHF » → « à 0.05 CHF » (minuscule initiale seulement, la devise reste en capitales). */
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

export default function AdminSettingsPage() {
  const toast = useToast();
  const [saved, setSaved] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [saving, setSaving] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let current = true;
    settingsService.getSettings().then(
      (s) => {
        if (!current) return;
        setSaved(s);
        setDraft(draftFromSettings(s));
      },
      (e: unknown) => {
        if (!current) return;
        setLoadError(e);
        toast.error(e);
      },
    );
    return () => {
      current = false;
    };
  }, [toast, reloadToken]);

  const set = useCallback(<K extends SettingsKey>(key: K, value: SettingsDraft[K]) => {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  }, []);

  const patch = useMemo(() => (saved && draft ? settingsPatch(saved, draft) : {}), [saved, draft]);
  const dirty = Object.keys(patch).length > 0 || (draft !== null && draft.mjsAddress === null);
  const preview = useMemo(() => (draft ? previewExample(draft) : null), [draft]);

  const save = async () => {
    if (!saved || !draft) return;
    const errs = validateSettings(draft);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error('Vérifiez les champs signalés');
      return;
    }
    if (Object.keys(patch).length === 0) return;
    setSaving(true);
    try {
      await settingsService.updateSettings(patch);
      const next: AppSettings = { ...saved, ...patch, updatedAt: new Date() };
      setSaved(next);
      setDraft(draftFromSettings(next));
      toast.success('Paramètres enregistrés', 'Ils s’appliquent aux prochains trajets publiés.');
    } catch (e) {
      toast.error(e);
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="Administration"
      title="Paramètres tarifaires"
      subtitle="Valeurs de référence utilisées pour calculer le coût des nouveaux trajets."
      back="/admin"
      backLabel="Tableau de bord"
    />
  );

  if (loadError && !saved) {
    return (
      <>
        {header}
        <EmptyState
          icon="alert"
          title="Paramètres indisponibles"
          description="Impossible de charger les paramètres tarifaires."
          action={
            <Button variant="secondary" leftIcon="repeat" onClick={() => {
                setLoadError(null);
                setReloadToken((n) => n + 1);
              }}
            >
              Réessayer
            </Button>
          }
        />
      </>
    );
  }

  if (!saved || !draft || !preview) {
    return (
      <>
        {header}
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
          <SkeletonCard />
        </div>
      </>
    );
  }

  const mod = (k: SettingsKey) => isFieldModified(saved, draft, k);
  const computedDays = previewWorkingDays({ ...draft, workingDaysMode: 'COMPUTED' });

  return (
    <>
      {header}

      <div className="mb-6 flex items-start gap-3 rounded-card border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-gold-ink">
        <Icon name="lock" size={18} className="mt-0.5 shrink-0" />
        <p>
          Les trajets déjà publiés ne sont pas modifiés : leurs paramètres sont figés au moment de la publication. Les changements
          s’appliquent uniquement aux trajets publiés ensuite.
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <SettingsGroup title="Destination">
            <AdminSettingField
              title="Adresse MJS"
              description="Destination « MJS » proposée aux conducteurs lors de la création d’un trajet."
              currentValue={saved.mjsAddress.label}
              modified={mod('mjsAddress')}
            >
              <AddressInput
                label="Adresse MJS"
                hideLabel
                value={draft.mjsAddress}
                onChange={(a) => set('mjsAddress', a)}
                search={geoService.searchAddress}
                error={errors.mjsAddress}
              />
            </AdminSettingField>
          </SettingsGroup>

          <SettingsGroup title="Carburant">
            <AdminSettingField
              title="Prix de référence du carburant"
              description="Prix au litre utilisé pour le coût carburant de chaque trajet."
              currentValue={formatFuelPrice(saved.fuelPricePerLiterCents)}
              modified={mod('fuelPricePerLiterCents')}
            >
              <NumberField
                label="Prix du carburant"
                hideLabel
                decimals={2}
                unit="CHF/L"
                min={0.01}
                max={10}
                value={draft.fuelPricePerLiterCents === null ? null : draft.fuelPricePerLiterCents / 100}
                onChange={(v) => set('fuelPricePerLiterCents', v === null ? null : Math.round(v * 100))}
                error={errors.fuelPricePerLiterCents}
              />
            </AdminSettingField>
          </SettingsGroup>

          <SettingsGroup title="Jours travaillés" description="Servent à répartir le coût annuel de parking sur une journée.">
            <AdminSettingField
              title="Semaines par an"
              currentValue={saved.weeksPerYear}
              modified={mod('weeksPerYear')}
            >
              <NumberField label="Semaines par an" hideLabel unit="semaines" min={1} max={53} stepper value={draft.weeksPerYear} onChange={(v) => set('weeksPerYear', v)} error={errors.weeksPerYear} />
            </AdminSettingField>
            <AdminSettingField title="Jours travaillés par semaine" currentValue={saved.daysPerWeek} modified={mod('daysPerWeek')}>
              <NumberField label="Jours par semaine" hideLabel unit="jours" min={1} max={7} stepper value={draft.daysPerWeek} onChange={(v) => set('daysPerWeek', v)} error={errors.daysPerWeek} />
            </AdminSettingField>
            <AdminSettingField title="Semaines de congés" currentValue={saved.vacationWeeks} modified={mod('vacationWeeks')}>
              <NumberField label="Semaines de congés" hideLabel unit="semaines" min={0} max={52} stepper value={draft.vacationWeeks} onChange={(v) => set('vacationWeeks', v)} error={errors.vacationWeeks} />
            </AdminSettingField>
            <AdminSettingField
              title="Jours non travaillés supplémentaires"
              description="Jours fériés ou ponts non couverts par les congés."
              currentValue={saved.extraDaysOff}
              modified={mod('extraDaysOff')}
            >
              <NumberField label="Jours supplémentaires" hideLabel unit="jours" min={0} max={366} stepper value={draft.extraDaysOff} onChange={(v) => set('extraDaysOff', v)} error={errors.extraDaysOff} />
            </AdminSettingField>
            <AdminSettingField
              title="Nombre de jours travaillés de référence"
              description="Calculé à partir des valeurs ci-dessus, ou saisi manuellement."
              currentValue={saved.workingDaysMode === 'MANUAL' ? `${saved.workingDaysManual} jours (manuel)` : 'calculé'}
              modified={mod('workingDaysMode') || (draft.workingDaysMode === 'MANUAL' && mod('workingDaysManual'))}
              computed={
                draft.workingDaysMode === 'COMPUTED' ? (
                  <>= {workingDaysFormula(draft)}</>
                ) : (
                  <span className="text-muted">Valeur calculée pour information : {computedDays} jours</span>
                )
              }
            >
              <div className="space-y-3">
                <SegmentedControl
                  ariaLabel="Mode de calcul des jours travaillés"
                  options={MODE_OPTIONS}
                  value={draft.workingDaysMode}
                  onChange={(v) => set('workingDaysMode', v)}
                  fullWidth
                />
                {draft.workingDaysMode === 'MANUAL' && (
                  <NumberField
                    label="Jours travaillés (saisie manuelle)"
                    hideLabel
                    unit="jours"
                    min={1}
                    max={366}
                    value={draft.workingDaysManual}
                    onChange={(v) => set('workingDaysManual', v)}
                    error={errors.workingDaysManual}
                  />
                )}
              </div>
            </AdminSettingField>
          </SettingsGroup>

          <SettingsGroup title="Arrondi et coûts inclus">
            <AdminSettingField
              title="Règle d’arrondi"
              description="Arrondi appliqué à la participation de chaque passager (au plus proche)."
              currentValue={ROUNDING_LABEL[saved.rounding]}
              modified={mod('rounding')}
            >
              <SegmentedControl<RoundingRule>
                ariaLabel="Règle d’arrondi"
                options={ROUNDING_OPTIONS}
                value={draft.rounding}
                onChange={(v) => set('rounding', v)}
                fullWidth
              />
            </AdminSettingField>
            <AdminSettingField
              title="Inclure le parking"
              description="Ajoute au coût du trajet la part journalière du parking annuel du conducteur."
              currentValue={saved.includeParking ? 'inclus' : 'non inclus'}
              modified={mod('includeParking')}
            >
              <Toggle ariaLabel="Inclure le parking" checked={draft.includeParking} onChange={(v) => set('includeParking', v)} />
            </AdminSettingField>
            <AdminSettingField
              title="Plafond du parking annuel"
              description={
                <>
                  Anti-fraude : coût annuel de parking maximal pris en compte, quel que soit le montant déclaré par le conducteur.
                  S’applique aux <strong className="font-medium text-ink">nouveaux</strong> trajets ; les trajets déjà publiés gardent
                  leur calcul figé.
                </>
              }
              currentValue={saved.maxAnnualParkingCostCents === null ? 'aucun plafond' : `${formatMoney(saved.maxAnnualParkingCostCents)}/an`}
              modified={mod('maxAnnualParkingCostCents')}
              computed={
                preview.maxParkingDailyCents !== null ? (
                  <>Part journalière maximale : {formatMoney(preview.maxParkingDailyCents)} ({preview.workingDays} jours travaillés)</>
                ) : undefined
              }
            >
              <div className="space-y-3">
                <Toggle
                  label="Aucun plafond"
                  checked={!draft.parkingCapEnabled}
                  onChange={(none) => set('parkingCapEnabled', !none)}
                />
                {draft.parkingCapEnabled && (
                  <MoneyField
                    label="Plafond du parking annuel"
                    hideLabel
                    placeholder="2400"
                    minCents={0}
                    maxCents={MAX_PARKING_CAP_CENTS}
                    valueCents={draft.maxAnnualParkingCostCents}
                    onChangeCents={(v) => set('maxAnnualParkingCostCents', v)}
                    error={errors.maxAnnualParkingCostCents}
                    hint="Montant par an, en CHF."
                  />
                )}
              </div>
            </AdminSettingField>
            <AdminSettingField
              title="Inclure le péage"
              description="Ajoute au coût du trajet le péage saisi par le conducteur."
              currentValue={saved.includeToll ? 'inclus' : 'non inclus'}
              modified={mod('includeToll')}
            >
              <Toggle ariaLabel="Inclure le péage" checked={draft.includeToll} onChange={(v) => set('includeToll', v)} />
            </AdminSettingField>
          </SettingsGroup>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <Card>
            <h2 className="font-display text-base font-semibold text-ink">Aperçu d’un calcul</h2>
            <p className="mt-1 text-sm text-muted">
              Exemple : {EXAMPLE_TRIP.roadDistanceKm} km, {String(EXAMPLE_TRIP.consumptionLPer100).replace('.', ',')} L/100 km, parking{' '}
              {formatMoney(EXAMPLE_TRIP.annualParkingCostCents)}/an, péage {formatMoney(EXAMPLE_TRIP.tollCents)}.
            </p>
            <dl className="mt-4 space-y-2 text-sm">
              <PreviewRow label="Jours travaillés" value={`${preview.workingDays} jours`} />
              <PreviewRow label="Carburant" value={formatMoney(preview.fuelCents)} />
              {draft.includeParking && preview.parkingCapped && (
                <PreviewRow label="Parking annuel retenu" value={`${formatMoney(preview.parkingAnnualUsedCents)} (plafonné)`} />
              )}
              <PreviewRow label="Parking / jour" value={draft.includeParking ? formatMoney(preview.parkingDailyCents) : 'non inclus'} />
              <PreviewRow label="Péage" value={draft.includeToll ? formatMoney(preview.tollCents) : 'non inclus'} />
              <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
                <dt className="font-medium text-ink">Coût du trajet</dt>
                <dd className="font-display text-lg font-semibold text-ink tabular">{formatMoney(preview.tripCostCents)}</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs font-medium uppercase tracking-wide text-muted">Participation par passager</p>
            <dl className="mt-2 space-y-1.5 text-sm">
              {preview.shares.map((s) => (
                <PreviewRow key={s.passengers} label={`${s.passengers} ${plural(s.passengers, 'passager', 'passagers')}`} value={formatMoney(s.cents)} />
              ))}
            </dl>
            <p className="mt-3 text-xs text-muted">Coefficient de distance 1, arrondi « {lowerFirst(ROUNDING_LABEL[draft.rounding])} ».</p>
            {draft.includeParking && (
              <p className="mt-1 text-xs text-muted">
                {preview.parkingCapCents === null
                  ? 'Aucun plafond : le parking déclaré par le conducteur est retenu tel quel.'
                  : `Parking plafonné à ${formatMoney(preview.parkingCapCents)}/an : un conducteur qui déclare davantage est ramené à ce montant (part journalière max ${formatMoney(preview.maxParkingDailyCents ?? 0)}).`}
              </p>
            )}
          </Card>

          <Card>
            <div className="flex flex-col gap-2">
              <Button fullWidth leftIcon="check" onClick={() => void save()} loading={saving} disabled={!dirty}>
                Enregistrer les paramètres
              </Button>
              <Button
                fullWidth
                variant="ghost"
                disabled={!dirty || saving}
                onClick={() => {
                  setDraft(draftFromSettings(saved));
                  setErrors({});
                }}
              >
                Annuler les modifications
              </Button>
            </div>
            <p className="mt-3 text-center text-xs text-muted">Dernière modification le {formatDate(saved.updatedAt)}</p>
          </Card>
        </aside>
      </div>
    </>
  );
}

function SettingsGroup({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card padding="none">
      <div className="border-b border-line px-4 py-3 sm:px-6">
        <h2 className="font-display text-base font-semibold tracking-tight text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      <div className="divide-y divide-line px-4 sm:px-6">{children}</div>
    </Card>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink tabular">{value}</dd>
    </div>
  );
}

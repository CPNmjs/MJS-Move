import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Address, UserPrivate, VehicleProfile } from '@/domain/types';
import { geoService, profileService } from '@/services';
import { AddressInput, Badge, Button, Card, Icon, TextField, useToast, type IconName } from '@/ui';
import {
  hasErrors,
  isVehicleComplete,
  normalizeVehicle,
  sameVehicle,
  validateName,
  validatePhone,
  validateVehicle,
  type VehicleErrors,
} from '@/features/auth/validation';
import { VehicleFields } from './VehicleFields';

const searchAddress = (q: string, signal: AbortSignal) => geoService.searchAddress(q, signal);

/* ------------------------------------------------------------------ */
/* Briques communes                                                    */
/* ------------------------------------------------------------------ */

function CardTitle({ icon, title, description, aside }: { icon: IconName; title: string; description?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-sunken text-ink-soft">
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-base font-semibold tracking-tight text-ink sm:text-lg">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {aside && <div className="shrink-0 pt-0.5">{aside}</div>}
    </div>
  );
}

/** Pied de formulaire : état « non enregistré », Annuler, Enregistrer. */
function FormFooter({
  dirty,
  saving,
  onCancel,
  showCancel = false,
  saveLabel = 'Enregistrer',
}: {
  dirty: boolean;
  saving: boolean;
  onCancel: () => void;
  /** Affiche « Annuler » même sans modification (ex. mode édition ouvert). */
  showCancel?: boolean;
  saveLabel?: string;
}) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted" aria-live="polite">
        {dirty ? (
          <span className="inline-flex items-center gap-1.5 text-warning-ink">
            <span className="size-1.5 rounded-full bg-warning" aria-hidden />
            Modifications non enregistrées
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="check" size={15} className="text-success" />À jour
          </span>
        )}
      </p>
      <div className="flex gap-2">
        {(dirty || showCancel) && (
          <Button variant="ghost" onClick={onCancel} disabled={saving} className="flex-1 sm:flex-none">
            Annuler
          </Button>
        )}
        <Button type="submit" variant="dark" loading={saving} disabled={!dirty} className="flex-1 sm:flex-none">
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

/** Notifie le parent quand l'état « modifié » change (pour bloquer une navigation accidentelle). */
function useReportDirty(dirty: boolean, onDirtyChange?: (dirty: boolean) => void) {
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
}

interface SectionProps {
  user: UserPrivate;
  onDirtyChange?: (dirty: boolean) => void;
}

/* ------------------------------------------------------------------ */
/* Informations personnelles                                          */
/* ------------------------------------------------------------------ */

interface InfoValues {
  firstName: string;
  lastName: string;
  phone: string;
}

const infoFrom = (u: UserPrivate): InfoValues => ({ firstName: u.firstName, lastName: u.lastName, phone: u.phone ?? '' });
const sameInfo = (a: InfoValues, b: InfoValues) =>
  a.firstName.trim() === b.firstName.trim() && a.lastName.trim() === b.lastName.trim() && a.phone.trim() === b.phone.trim();

export function PersonalInfoSection({ user, onDirtyChange }: SectionProps) {
  const toast = useToast();
  const base = infoFrom(user);
  const [draft, setDraft] = useState<InfoValues | null>(null);
  const [errors, setErrors] = useState<Partial<InfoValues>>({});
  const [saving, setSaving] = useState(false);
  const values = draft ?? base;
  const dirty = draft !== null && !sameInfo(draft, base);
  useReportDirty(dirty, onDirtyChange);

  const set = (k: keyof InfoValues) => (e: { target: { value: string } }) => {
    setDraft({ ...values, [k]: e.target.value });
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const cancel = () => {
    setDraft(null);
    setErrors({});
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    const next: Partial<InfoValues> = {
      firstName: validateName(values.firstName, 'prénom') ?? undefined,
      lastName: validateName(values.lastName, 'nom') ?? undefined,
      phone: validatePhone(values.phone) ?? undefined,
    };
    setErrors(next);
    if (hasErrors(next)) return;
    setSaving(true);
    try {
      await profileService.updateProfile({
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        phone: values.phone.trim() || null,
      });
      setDraft(null);
      toast.success('Informations enregistrées');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card as="section" padding="lg" aria-label="Informations personnelles">
      <form noValidate onSubmit={onSubmit}>
        <CardTitle icon="user" title="Informations personnelles" description="Votre nom apparaît sous la forme « Prénom N. » sur vos trajets." />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <TextField label="Prénom" autoComplete="given-name" required value={values.firstName} error={errors.firstName} onChange={set('firstName')} />
          <TextField label="Nom" autoComplete="family-name" required value={values.lastName} error={errors.lastName} onChange={set('lastName')} />
          <TextField
            label="Téléphone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            leftIcon="phone"
            placeholder="+41 79 123 45 67"
            hint="Facultatif. Jamais affiché publiquement."
            value={values.phone}
            error={errors.phone}
            onChange={set('phone')}
          />
          <TextField
            label="E-mail professionnel"
            type="email"
            leftIcon="mail"
            value={user.email}
            disabled
            readOnly
            hint="Identifiant de connexion, non modifiable."
          />
        </div>
        <FormFooter dirty={dirty} saving={saving} onCancel={cancel} />
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Domicile                                                            */
/* ------------------------------------------------------------------ */

export function HomeAddressSection({ user, onDirtyChange }: SectionProps) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState<Address | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const current = user.homeAddress;
  const dirty = editing && address !== null && address.label !== current?.label;
  useReportDirty(dirty, onDirtyChange);

  const start = () => {
    setAddress(current);
    setError(undefined);
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setAddress(null);
    setError(undefined);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!address) {
      setError('Choisissez votre nouvelle adresse dans la liste de suggestions.');
      return;
    }
    if (!dirty) return cancel();
    setSaving(true);
    try {
      await profileService.setHomeAddress(address);
      toast.success('Adresse mise à jour', 'Les distances seront recalculées pour vos prochaines recherches.');
      cancel();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card as="section" padding="lg" aria-label="Domicile">
      <CardTitle
        icon="home"
        title="Domicile"
        description="Point de départ par défaut de vos trajets."
        aside={
          <Badge tone="neutral" icon="lock">
            Privé
          </Badge>
        }
      />
      {editing ? (
        <form noValidate onSubmit={onSubmit} className="animate-fade-in">
          <AddressInput
            label="Nouvelle adresse"
            required
            autoFocus
            value={address}
            onChange={(a) => {
              setAddress(a);
              if (a) setError(undefined);
            }}
            search={searchAddress}
            error={error}
            hint="Saisissez le numéro, la rue et la commune, puis choisissez une suggestion."
          />
          <FormFooter dirty={dirty} saving={saving} onCancel={cancel} showCancel />
        </form>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          {current ? (
            <div className="min-w-0">
              <p className="text-[0.9375rem] font-medium text-ink">{current.label}</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                <Icon name="users" size={15} />
                Visible des collègues : <span className="font-medium text-ink-soft">{current.city}</span>
              </p>
            </div>
          ) : (
            <p className="text-sm text-warning-ink">Aucune adresse renseignée.</p>
          )}
          <Button variant="secondary" leftIcon="edit" onClick={start} className="shrink-0">
            Modifier
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Véhicule                                                            */
/* ------------------------------------------------------------------ */

export function VehicleSection({ user, onDirtyChange }: SectionProps) {
  const toast = useToast();
  const base = user.vehicle;
  const [draft, setDraft] = useState<VehicleProfile | null>(null);
  const [errors, setErrors] = useState<VehicleErrors>({});
  const [saving, setSaving] = useState(false);
  const values = draft ?? base;
  const dirty = draft !== null && !sameVehicle(draft, base);
  useReportDirty(dirty, onDirtyChange);
  const complete = isVehicleComplete(base);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    const next = validateVehicle(values);
    setErrors(next);
    if (hasErrors(next)) return;
    setSaving(true);
    try {
      await profileService.updateVehicle(normalizeVehicle(values));
      setDraft(null);
      toast.success('Véhicule enregistré', 'Ces valeurs seront utilisées pour vos prochains trajets publiés.');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card as="section" padding="lg" aria-label="Véhicule">
      <form noValidate onSubmit={onSubmit}>
        <CardTitle
          icon="car"
          title="Véhicule"
          description="Utilisé pour calculer les frais partagés quand vous conduisez."
          aside={
            complete ? (
              <Badge tone="success" dot>
                Complet
              </Badge>
            ) : (
              <Badge tone="warning" dot>
                À compléter
              </Badge>
            )
          }
        />
        <VehicleFields
          value={values}
          onChange={(v) => {
            setDraft(v);
            setErrors({});
          }}
          errors={errors}
          disabled={saving}
        />
        <p className="mt-5 flex items-start gap-2 text-sm text-muted">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          Les trajets déjà publiés conservent les paramètres en vigueur lors de leur publication.
        </p>
        <FormFooter
          dirty={dirty}
          saving={saving}
          onCancel={() => {
            setDraft(null);
            setErrors({});
          }}
        />
      </form>
    </Card>
  );
}

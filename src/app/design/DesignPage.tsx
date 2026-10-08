/**
 * Vitrine du design system — route /design, DÉVELOPPEMENT UNIQUEMENT (exclue du build de production).
 * Les données ci-dessous sont des exemples locaux pour la revue visuelle des composants.
 */
import { useState, type ReactNode } from 'react';
import type { Address, Payment, Ride, RideSnapshot } from '@/domain/types';
import {
  AddressInput,
  AdminSettingField,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DistanceBadge,
  EmptyState,
  Icon,
  ICON_NAMES,
  IconButton,
  MjsEmblem,
  MjsLogo,
  Modal,
  MoneyField,
  NumberField,
  PageHeader,
  PaymentCard,
  PriceSummary,
  RideCard,
  Section,
  SegmentedControl,
  Select,
  Skeleton,
  SkeletonCard,
  SkeletonText,
  Spinner,
  StatCard,
  StatusBadge,
  TabPanel,
  Tabs,
  TextField,
  Toggle,
  useToast,
  UserAvatar,
  WizardSteps,
} from '@/ui';

const SAMPLE_ADDRESSES: Address[] = [
  { label: '12 Rue de la Gare 74100 Annemasse', city: 'Annemasse', postcode: '74100', location: { lat: 46.193, lng: 6.234 } },
  { label: '3 Avenue de Genève 74160 Saint-Julien-en-Genevois', city: 'Saint-Julien-en-Genevois', postcode: '74160', location: { lat: 46.144, lng: 6.081 } },
  { label: '8 Place du Marché 74200 Thonon-les-Bains', city: 'Thonon-les-Bains', postcode: '74200', location: { lat: 46.371, lng: 6.479 } },
];

const snapshot: RideSnapshot = {
  fuelPriceUsedCents: 200,
  workingDaysUsed: 228,
  annualParkingCostUsedCents: 120000,
  parkingCapApplied: false,
  consumptionUsed: 6.5,
  roadDistanceKm: 32,
  tollUsedCents: 250,
  fuelCostCents: 416,
  parkingDailyCostCents: 526,
  calculatedTripCostCents: 1192,
  rounding: 'CENT',
  distanceSource: 'ROUTING',
};

const now = new Date();
const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
tomorrow.setHours(7, 45, 0, 0);

const ride: Ride = {
  id: 'r1',
  driverId: 'u2',
  driverName: 'Camille R.',
  driverInitials: 'CR',
  vehicleLabel: 'Peugeot 308',
  departure: { label: 'Annemasse', city: 'Annemasse', location: { lat: 46.193, lng: 6.234 } },
  destination: { label: 'MJS', city: 'Meyrin', location: { lat: 46.23, lng: 6.07 }, isMjs: true },
  departureAt: tomorrow,
  dayKey: '2026-10-08',
  seatsTotal: 3,
  seatsTaken: 1,
  pendingCount: 2,
  snapshot,
  status: 'OPEN',
  recurrenceGroupId: 'g1',
  finalShares: null,
  createdAt: now,
  completedAt: null,
  cancelledAt: null,
};

const payment: Payment = {
  id: 'p1',
  rideId: 'r1',
  bookingId: 'r1_u3',
  driverId: 'u2',
  passengerId: 'u3',
  driverName: 'Camille R.',
  passengerName: 'Julien Morel',
  rideDate: now,
  rideLabel: 'Annemasse → MJS',
  amountCents: 596,
  status: 'PENDING',
  createdAt: now,
  receivedAt: null,
  cancelledAt: null,
};

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <Card>{children}</Card>
    </Section>
  );
}

export default function DesignPage() {
  const toast = useToast();
  const [addr, setAddr] = useState<Address | null>(null);
  const [num, setNum] = useState<number | null>(6.5);
  const [seats, setSeats] = useState<number | null>(3);
  const [toll, setToll] = useState<number | null>(250);
  const [text, setText] = useState('');
  const [sel, setSel] = useState<'CENT' | 'FIVE_CENTS' | 'TEN_CENTS' | 'FIFTY_CENTS' | ''>('CENT');
  const [tog, setTog] = useState(true);
  const [seg, setSeg] = useState<'upcoming' | 'past'>('upcoming');
  const [seg4, setSeg4] = useState<'today' | 'tomorrow' | 'week' | 'date'>('date');
  const [seg3, setSeg3] = useState<'HOME' | 'PARK_AND_RIDE' | 'OTHER'>('PARK_AND_RIDE');
  const [tab, setTab] = useState<'driver' | 'passenger'>('driver');
  const [step, setStep] = useState(2);
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [checked, setChecked] = useState(false);

  const fakeSearch = (q: string, signal: AbortSignal) =>
    new Promise<Address[]>((resolve, reject) => {
      const t = window.setTimeout(() => resolve(SAMPLE_ADDRESSES.filter((a) => a.label.toLowerCase().includes(q.toLowerCase()))), 350);
      signal.addEventListener('abort', () => {
        window.clearTimeout(t);
        reject(new DOMException('aborted', 'AbortError'));
      });
    });

  return (
    <div className="min-h-dvh bg-canvas px-4 py-8 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-6xl space-y-10">
        <PageHeader eyebrow="Design system" title="MJS Move — composants" subtitle="Vitrine de développement (non incluse en production). Importer depuis @/ui." />

        <Block title="Marque">
          <div className="flex flex-wrap items-center gap-10">
            <MjsEmblem size={64} title="Emblème MJS" />
            <MjsEmblem size={40} tone="ink" />
            <MjsLogo />
            <MjsLogo variant="compact" />
            <MjsLogo variant="wordmark" />
          </div>
        </Block>

        <Block title="Couleurs">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {['brand', 'ink', 'ink-soft', 'muted', 'faint', 'line', 'canvas', 'sunken', 'gold', 'gold-soft', 'success', 'warning', 'danger', 'info', 'brand-soft', 'surface'].map((c) => (
              <div key={c} className="text-xs">
                <div className="h-12 rounded-[10px] border border-line" style={{ background: `var(--color-${c})` }} />
                <p className="mt-1 font-mono text-muted">{c}</p>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Boutons">
          <div className="flex flex-wrap items-center gap-3">
            <Button leftIcon="plus">Proposer un trajet</Button>
            <Button variant="dark">Sombre</Button>
            <Button variant="secondary" rightIcon="arrow-right">
              Secondaire
            </Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger" leftIcon="trash">
              Danger
            </Button>
            <Button loading>Chargement</Button>
            <Button disabled>Désactivé</Button>
            <Button size="sm">Petit</Button>
            <Button size="lg">Grand</Button>
            <IconButton icon="settings" label="Réglages" />
            <IconButton icon="edit" label="Modifier" variant="secondary" />
            <IconButton icon="trash" label="Supprimer" variant="danger" />
            <Spinner />
          </div>
        </Block>

        <Block title="Icônes">
          <div className="grid grid-cols-4 gap-4 sm:grid-cols-8 lg:grid-cols-12">
            {ICON_NAMES.map((n) => (
              <div key={n} className="flex flex-col items-center gap-1.5 text-ink-soft">
                <Icon name={n} size={22} />
                <span className="text-[0.625rem] text-muted">{n}</span>
              </div>
            ))}
          </div>
        </Block>

        <Block title="Badges, avatars">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="ride" status="OPEN" />
            <StatusBadge kind="ride" status="COMPLETED" />
            <StatusBadge kind="ride" status="CANCELLED" />
            <StatusBadge kind="booking" status="PENDING" />
            <StatusBadge kind="booking" status="CONFIRMED" />
            <StatusBadge kind="booking" status="REJECTED" />
            <StatusBadge kind="payment" status="RECEIVED" />
            <DistanceBadge km={0.8} />
            <DistanceBadge km={3.4} />
            <DistanceBadge km={12} suffix="" />
            <Badge tone="gold" icon="sparkle">
              Premium
            </Badge>
            <UserAvatar name="Camille Roux" size="sm" />
            <UserAvatar name="Julien Morel" />
            <UserAvatar name="Inès Dupont" size="lg" />
            <UserAvatar initials="AD" size="xl" tone="ink" />
          </div>
        </Block>

        <Section title="Statistiques">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="À recevoir" value="23.40 CHF" hint="4 paiements en attente" icon="wallet" tone="brand" />
            <StatCard label="Reçu ce mois" value="58.20 CHF" icon="check" tone="success" to="/design" />
            <StatCard label="Demandes en attente" value="2" icon="bell" tone="warning" />
            <StatCard label="CO₂ évité" value="142 kg" icon="leaf" tone="gold" loading />
          </div>
        </Section>

        <Section title="Cartes métier">
          <div className="grid gap-4 lg:grid-cols-2">
            <RideCard ride={ride} distanceKm={1.4} estimatedShareCents={596} onClick={() => toast.info('Carte cliquée')} />
            <RideCard ride={ride} perspective="driver" to="/design" />
            <RideCard ride={{ ...ride, seatsTaken: 3 }} distanceKm={6.2} estimatedShareCents={397} bookingStatus="CONFIRMED" />
            <RideCard
              ride={{
                ...ride,
                seatsTaken: 1,
                departure: { label: 'Saint-Julien-en-Genevois', city: 'Saint-Julien-en-Genevois', location: { lat: 46.144, lng: 6.081 } },
                destination: { label: 'Plan-les-Ouates', city: 'Plan-les-Ouates', location: { lat: 46.166, lng: 6.108 }, isMjs: true },
              }}
              distanceKm={12.4}
              estimatedShareCents={120_000}
            />
            <PaymentCard
              payment={payment}
              perspective="driver"
              selectable
              selected={checked}
              onSelectedChange={setChecked}
              actions={
                <Button size="sm" variant="secondary" leftIcon="check" onClick={() => toast.success('Paiement marqué reçu')}>
                  Marquer reçu
                </Button>
              }
            />
            <PaymentCard payment={{ ...payment, status: 'RECEIVED' }} perspective="passenger" />
            <PaymentCard
              payment={{ ...payment, passengerName: 'Marie-Christine Bonnefoy-Lacombe', rideLabel: 'Saint-Julien-en-Genevois → MJS', amountCents: 120_000 }}
              perspective="driver"
              selectable
              selected={false}
              onSelectedChange={() => undefined}
            />
            <PaymentCard payment={payment} perspective="passenger" />
          </div>
        </Section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="PriceSummary">
            <PriceSummary snapshot={snapshot} passengers={2} coefficient={0.85} shareCents={507} explanationOpen />
          </Section>
          <Section title="Formulaires">
            <Card className="space-y-5">
              <AddressInput label="Adresse de départ" value={addr} onChange={setAddr} search={fakeSearch} hint="Essayez « rue » ou « ann »" required />
              <TextField label="E-mail" type="email" leftIcon="mail" value={text} onChange={(e) => setText(e.target.value)} placeholder="prenom.nom@mjs.ch" />
              <TextField label="Mot de passe" type="password" error="Au moins 8 caractères." defaultValue="abc" />
              <NumberField label="Consommation" unit="L/100 km" decimals={1} value={num} onChange={setNum} />
              <NumberField label="Places proposées" stepper min={1} max={4} value={seats} onChange={setSeats} />
              <MoneyField label="Péage" valueCents={toll} onChangeCents={setToll} minCents={0} hint="Dernière valeur saisie pré-remplie" />
              <Select
                label="Arrondi"
                value={sel}
                onChange={setSel}
                options={[
                  { value: 'CENT', label: 'Au centime' },
                  { value: 'FIVE_CENTS', label: '0.05 CHF' },
                  { value: 'TEN_CENTS', label: '0.10 CHF' },
                  { value: 'FIFTY_CENTS', label: '0.50 CHF' },
                ]}
              />
              <Toggle label="Inclure le parking" description="Ajoute la part journalière de la place de parking." checked={tog} onChange={setTog} />
              <Checkbox label="Trajet récurrent" checked={checked} onChange={setChecked} />
              <SegmentedControl ariaLabel="Période" value={seg} onChange={setSeg} options={[{ value: 'upcoming', label: 'À venir' }, { value: 'past', label: 'Passés' }]} />
              {/* Cas contraints : 4 options dans 18rem (filtre /rides) et 3 options avec icônes (/offer). */}
              <div className="w-full max-w-[18rem]" data-demo="segmented-18rem">
                <SegmentedControl
                  ariaLabel="Période de recherche"
                  size="sm"
                  fullWidth
                  value={seg4}
                  onChange={setSeg4}
                  options={[
                    { value: 'today', label: 'Aujourd’hui' },
                    { value: 'tomorrow', label: 'Demain' },
                    { value: 'week', label: '7 jours' },
                    { value: 'date', label: 'Date', icon: 'calendar' },
                  ]}
                />
              </div>
              <SegmentedControl
                ariaLabel="Type de point de départ"
                fullWidth
                value={seg3}
                onChange={setSeg3}
                options={[
                  { value: 'HOME', label: 'Domicile', icon: 'home' },
                  { value: 'PARK_AND_RIDE', label: 'Parking relais', icon: 'car' },
                  { value: 'OTHER', label: 'Autre', icon: 'map-pin' },
                ]}
              />
            </Card>
          </Section>
        </div>

        <Block title="Onglets, étapes">
          <Tabs
            idPrefix="demo"
            ariaLabel="Paiements"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'driver', label: 'À recevoir', count: 3 },
              { id: 'passenger', label: 'À régler' },
            ]}
          />
          <TabPanel idPrefix="demo" id="driver" active={tab === 'driver'} className="py-4 text-sm text-muted">
            Contenu « À recevoir »
          </TabPanel>
          <TabPanel idPrefix="demo" id="passenger" active={tab === 'passenger'} className="py-4 text-sm text-muted">
            Contenu « À régler »
          </TabPanel>
          <div className="mt-4 grid gap-6 lg:grid-cols-[16rem_1fr]">
            <WizardSteps
              current={step}
              onStepClick={setStep}
              steps={['Départ', 'Destination', 'Date & heure', 'Places', 'Frais', 'Résumé', 'Publication'].map((l, i) => ({ id: String(i), label: l }))}
            />
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                Précédent
              </Button>
              <Button onClick={() => setStep((s) => Math.min(6, s + 1))}>Suivant</Button>
            </div>
          </div>
        </Block>

        <Block title="Retours & dialogues">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => toast.success('Demande envoyée', 'Le conducteur va être notifié.')}>
              Toast succès
            </Button>
            <Button variant="secondary" onClick={() => toast.error(new Error('boom'))}>
              Toast erreur
            </Button>
            <Button variant="secondary" onClick={() => setModal(true)}>
              Modal
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(true)}>
              ConfirmDialog
            </Button>
          </div>
          <Modal
            open={modal}
            onClose={() => setModal(false)}
            title="Modifier le péage"
            description="Le coût du trajet sera recalculé."
            footer={
              <>
                <Button variant="secondary" onClick={() => setModal(false)}>
                  Annuler
                </Button>
                <Button onClick={() => setModal(false)}>Enregistrer</Button>
              </>
            }
          >
            <MoneyField label="Péage" valueCents={toll} onChangeCents={setToll} />
          </Modal>
          <ConfirmDialog
            open={confirm}
            tone="danger"
            title="Annuler ce trajet ?"
            message="Les passagers confirmés verront le trajet comme annulé. Cette action est irréversible."
            confirmLabel="Annuler le trajet"
            cancelLabel="Conserver"
            onCancel={() => setConfirm(false)}
            onConfirm={async () => {
              await new Promise((r) => setTimeout(r, 800));
              setConfirm(false);
              toast.success('Trajet annulé (démo)');
            }}
          />
        </Block>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="États vides & chargement">
            <EmptyState icon="car" title="Aucun trajet pour ce jour" description="Essayez un autre jour ou proposez vous-même un trajet." action={<Button leftIcon="plus">Proposer un trajet</Button>} />
          </Section>
          <Section title="Skeletons">
            <div className="space-y-3">
              <SkeletonCard />
              <Card>
                <div className="flex items-center gap-3">
                  <Skeleton circle className="size-10" />
                  <SkeletonText lines={2} className="flex-1" />
                </div>
              </Card>
            </div>
          </Section>
        </div>

        <Section title="AdminSettingField">
          <Card className="divide-y divide-line py-0">
            <AdminSettingField title="Prix du carburant" description="Utilisé pour tous les nouveaux trajets. Les trajets déjà publiés gardent leur prix figé." currentValue="2.00 CHF/L" modified>
              <NumberField label="Prix du carburant" hideLabel unit="CHF/L" decimals={2} value={2.05} onChange={() => undefined} />
            </AdminSettingField>
            <AdminSettingField title="Inclure le péage" description="Ajoute le péage saisi par le conducteur au coût du trajet.">
              <Toggle ariaLabel="Inclure le péage" checked={tog} onChange={setTog} />
            </AdminSettingField>
          </Card>
        </Section>
      </div>
    </div>
  );
}

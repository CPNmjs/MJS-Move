/**
 * Logique d'affichage de l'administration (§31) — fonctions pures, testées (adminModel.test.ts).
 * Les calculs tarifaires sont délégués à `@/domain/pricing` (aucune formule ici).
 */
import {
  applyParkingCap,
  calculateFuelCost,
  calculateParkingDailyCost,
  calculatePassengerShare,
  calculateTripCost,
  computeWorkingDays,
} from '@/domain/pricing';
import { formatFuelPrice, formatMoney, plural } from '@/domain/format';
import type { AppSettings, AuditAction, AuditLog, RoundingRule, UserPrivate } from '@/domain/types';

// ---------------------------------------------------------------- Audit

export const AUDIT_ACTION_LABEL: Record<AuditAction, string> = {
  BOOKING_ACCEPTED: 'Réservation acceptée',
  BOOKING_REJECTED: 'Réservation refusée',
  RIDE_CANCELLED: 'Trajet annulé',
  RIDE_COMPLETED: 'Trajet clôturé',
  PAYMENT_RECEIVED: 'Paiement reçu',
  PAYMENT_CANCELLED: 'Paiement annulé',
  SETTINGS_UPDATED: 'Paramètres modifiés',
  USER_UPDATED: 'Utilisateur modifié',
};

export const AUDIT_ACTION_TONE: Record<AuditAction, 'success' | 'danger' | 'info' | 'neutral' | 'gold'> = {
  BOOKING_ACCEPTED: 'success',
  BOOKING_REJECTED: 'danger',
  RIDE_CANCELLED: 'danger',
  RIDE_COMPLETED: 'info',
  PAYMENT_RECEIVED: 'success',
  PAYMENT_CANCELLED: 'danger',
  SETTINGS_UPDATED: 'gold',
  USER_UPDATED: 'neutral',
};

/** Libellés FR des clés de détails connues (sinon la clé brute est affichée). */
const DETAIL_LABEL: Record<string, string> = {
  amountCents: 'Montant',
  passengerId: 'Passager',
  active: 'Compte',
  role: 'Rôle',
  bookingsCancelled: 'Réservations annulées',
  byAdmin: 'Par un administrateur',
  fuelPricePerLiterCents: 'Prix carburant',
  weeksPerYear: 'Semaines/an',
  daysPerWeek: 'Jours/semaine',
  vacationWeeks: 'Semaines de congés',
  extraDaysOff: 'Jours supplémentaires',
  workingDaysMode: 'Mode jours travaillés',
  workingDaysManual: 'Jours travaillés (manuel)',
  rounding: 'Arrondi',
  includeParking: 'Parking inclus',
  includeToll: 'Péage inclus',
  mjsAddress: 'Adresse MJS',
  tripCostCents: 'Coût du trajet',
  totalCents: 'Total des parts',
  passengers: 'Passagers',
  tollCents: 'Péage',
  previousStatus: 'Statut précédent',
  rideId: 'Trajet',
  approved: 'Première validation',
  via: 'Source',
  maxAnnualParkingCostCents: 'Plafond du parking annuel',
  previousMaxAnnualParkingCostCents: 'Plafond précédent',
};

const CENTS_KEYS = new Set([
  'amountCents',
  'fuelPricePerLiterCents',
  'tollCents',
  'tripCostCents',
  'totalCents',
  'maxAnnualParkingCostCents',
  'previousMaxAnnualParkingCostCents',
]);

/** Clés du plafond du parking : null = « aucun plafond ». */
const PARKING_CAP_KEYS = new Set(['maxAnnualParkingCostCents', 'previousMaxAnnualParkingCostCents']);

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'en attente',
  CONFIRMED: 'confirmée',
  REJECTED: 'refusée',
  CANCELLED: 'annulée',
};

function formatDetailValue(key: string, value: string | number | boolean | null): string {
  if (value === null) return PARKING_CAP_KEYS.has(key) ? 'aucun plafond' : '—';
  if (typeof value === 'boolean') {
    if (key === 'active') return value ? 'activé' : 'désactivé';
    return value ? 'oui' : 'non';
  }
  if (typeof value === 'number') {
    if (CENTS_KEYS.has(key)) return key === 'fuelPricePerLiterCents' ? formatFuelPrice(value) : formatMoney(value);
    return String(value);
  }
  if (key === 'role') return value === 'ADMIN' ? 'administrateur' : 'utilisateur';
  if (key === 'rounding' && isRoundingRule(value)) return ROUNDING_LABEL[value];
  if (key === 'workingDaysMode') return value === 'MANUAL' ? 'manuel' : 'calculé';
  if (key === 'previousStatus') return STATUS_LABEL[value] ?? value;
  if (key === 'mjsAddress') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && 'label' in parsed && typeof parsed.label === 'string') return parsed.label;
    } catch {
      /* valeur tronquée : affichage brut */
    }
  }
  return value;
}

/** Clés de détails déjà représentées par la cible (nom du passager, trajet) : non répétées dans le texte. */
const DETAIL_HIDDEN = new Set(['passengerId', 'rideId']);

/** Détails d'une entrée d'audit en texte FR lisible (« Montant : 4.16 CHF · Compte : désactivé »). */
export function describeAuditDetails(log: Pick<AuditLog, 'details'>): string {
  return Object.entries(log.details)
    .filter(([k]) => !DETAIL_HIDDEN.has(k))
    .map(([k, v]) => `${DETAIL_LABEL[k] ?? k} : ${formatDetailValue(k, v)}`)
    .join(' · ');
}

const BOOKING_LIKE: ReadonlySet<AuditAction> = new Set(['BOOKING_ACCEPTED', 'BOOKING_REJECTED', 'PAYMENT_RECEIVED', 'PAYMENT_CANCELLED']);

/**
 * Passager concerné par une entrée d'audit : `details.passengerId`, sinon déduit de l'id
 * déterministe de réservation / paiement (`{rideId}_{passengerId}`).
 */
export function auditPassengerId(log: Pick<AuditLog, 'action' | 'targetId' | 'details'>): string | null {
  const fromDetails = log.details.passengerId;
  if (typeof fromDetails === 'string' && fromDetails) return fromDetails;
  if (BOOKING_LIKE.has(log.action)) {
    const i = log.targetId.lastIndexOf('_');
    if (i > 0 && i < log.targetId.length - 1) return log.targetId.slice(i + 1);
  }
  return null;
}

/** uid à résoudre en noms pour une liste d'entrées (auteurs, passagers, comptes ciblés), dédoublonnés. */
export function auditUids(logs: ReadonlyArray<Pick<AuditLog, 'action' | 'actorId' | 'targetId' | 'details'>>): string[] {
  const set = new Set<string>();
  for (const log of logs) {
    if (log.actorId && log.actorId !== 'admin-script') set.add(log.actorId);
    const p = auditPassengerId(log);
    if (p) set.add(p);
    if (log.action === 'USER_UPDATED' && log.targetId) set.add(log.targetId);
  }
  return [...set];
}

export interface AuditPartyLabel {
  /** Texte affiché (nom lisible). */
  label: string;
  /** Identifiant technique (infobulle). */
  title: string;
}

/**
 * Noms résolus par uid : string = nom, null = introuvable (compte supprimé, script…),
 * absent = résolution en cours.
 */
export type AuditNames = Readonly<Record<string, string | null>>;

function nameOf(uid: string, names: AuditNames, unknown: string): string {
  const n = names[uid];
  return n === undefined ? '…' : (n ?? unknown);
}

/** Nom d'une personne à partir de son uid (« Compte inconnu » si introuvable, « … » pendant la résolution). */
export function auditPersonLabel(uid: string, names: AuditNames): AuditPartyLabel {
  if (uid === 'admin-script') return { label: 'Script d’administration', title: uid };
  return { label: nameOf(uid, names, 'Compte inconnu'), title: uid };
}

/** Cible lisible d'une entrée d'audit (« Réservation de Jean D. », « Trajet », « Paramètres globaux »…). */
export function auditTargetLabel(
  log: Pick<AuditLog, 'action' | 'targetId' | 'details'>,
  names: AuditNames,
): AuditPartyLabel {
  const passengerId = auditPassengerId(log);
  const passenger = passengerId ? nameOf(passengerId, names, 'passager inconnu') : null;
  switch (log.action) {
    case 'USER_UPDATED':
      return auditPersonLabel(log.targetId, names);
    case 'SETTINGS_UPDATED':
      return { label: 'Paramètres globaux', title: log.targetId };
    case 'RIDE_CANCELLED':
    case 'RIDE_COMPLETED':
      return { label: 'Trajet', title: log.targetId };
    case 'BOOKING_ACCEPTED':
    case 'BOOKING_REJECTED':
      return { label: passenger ? `Réservation de ${passenger}` : 'Réservation', title: log.targetId };
    case 'PAYMENT_RECEIVED':
    case 'PAYMENT_CANCELLED':
      return { label: passenger ? `Paiement de ${passenger}` : 'Paiement', title: log.targetId };
    default:
      return { label: log.targetId, title: log.targetId };
  }
}

// ---------------------------------------------------------------- Utilisateurs

/** Minuscule + sans accents, pour une recherche tolérante. */
export function normalizeSearch(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Recherche locale sur nom, prénom, e-mail et commune. Requête vide → liste inchangée. */
export function filterUsers<T extends Pick<UserPrivate, 'firstName' | 'lastName' | 'email' | 'homeAddress'>>(
  users: readonly T[],
  query: string,
): T[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...users];
  return users.filter((u) => {
    const hay = normalizeSearch(`${u.firstName} ${u.lastName} ${u.email} ${u.homeAddress?.city ?? ''}`);
    return terms.every((t) => hay.includes(t));
  });
}

/**
 * Après validation d'un compte en attente : le retire de la file d'attente et le marque actif
 * dans la liste générale (s'il y est chargé).
 */
export function applyUserValidated<T extends Pick<UserPrivate, 'id' | 'active'> & Partial<Pick<UserPrivate, 'approvedAt'>>>(
  lists: { pending: readonly T[]; all: readonly T[] },
  uid: string,
  now: Date = new Date(),
): { pending: T[]; all: T[] } {
  return {
    pending: lists.pending.filter((u) => u.id !== uid),
    all: lists.all.map((u) => (u.id === uid ? { ...u, active: true, ...('approvedAt' in u && u.approvedAt == null ? { approvedAt: now } : {}) } : u)),
  };
}

export type UserAccountState = 'ACTIVE' | 'PENDING' | 'DISABLED';

/**
 * État d'un compte : actif ; en attente (jamais validé : inactif ET approvedAt null) ;
 * désactivé (inactif après une première validation).
 */
export function userAccountState(u: Pick<UserPrivate, 'active'> & Partial<Pick<UserPrivate, 'approvedAt'>>): UserAccountState {
  if (u.active) return 'ACTIVE';
  return u.approvedAt == null ? 'PENDING' : 'DISABLED';
}

/**
 * « Nommer admin » n'est proposé que pour un compte ACTIF (ni en attente de validation, ni désactivé).
 * Retirer le rôle reste toujours possible (voir {@link canDemoteFromAdmin}).
 */
export function canPromoteToAdmin(u: Pick<UserPrivate, 'active' | 'role'> & Partial<Pick<UserPrivate, 'approvedAt'>>): boolean {
  return u.role !== 'ADMIN' && userAccountState(u) === 'ACTIVE';
}

/** « Retirer admin » : proposé pour tout administrateur, quel que soit l'état du compte. */
export function canDemoteFromAdmin(u: Pick<UserPrivate, 'role'>): boolean {
  return u.role === 'ADMIN';
}

/** Libellé du compteur de comptes en attente (« Aucun », « 1 compte », « 3 comptes »). */
export function pendingUsersHint(n: number): string {
  if (n <= 0) return 'Aucun compte à valider';
  return `${n} ${plural(n, 'compte à valider', 'comptes à valider')}`;
}

/** Un administrateur ne peut ni modifier son propre rôle, ni désactiver son propre compte. */
export function canEditUser(meId: string, target: Pick<UserPrivate, 'id'>): boolean {
  return meId !== target.id;
}

// ---------------------------------------------------------------- Dashboard

/** Taux 0..1 → « 72 % » (borné). */
export function formatPercent(rate: number): string {
  const r = Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0;
  return `${Math.round(r * 100)} %`;
}

/** Kilogrammes → « 12,4 kg » ou « 1,3 t » au-delà de 1 000 kg. */
export function formatCo2(kg: number): string {
  const v = Number.isFinite(kg) && kg > 0 ? kg : 0;
  const fmt = (n: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n);
  return v >= 1000 ? `${fmt(v / 1000)} t` : `${fmt(v)} kg`;
}

/** Hypothèse affichée sous l'indicateur CO₂ (facteur fourni par le service). */
export function co2Hypothesis(kgPerKm: number): string {
  const grams = Math.round(kgPerKm * 1000);
  return `Indicatif : ~${grams} g CO₂/km par voiture évitée, sur les trajets clôturés.`;
}

// ---------------------------------------------------------------- Paramètres tarifaires

export const ROUNDING_LABEL: Record<RoundingRule, string> = {
  CENT: 'Au centime',
  FIVE_CENTS: 'À 0.05 CHF',
  TEN_CENTS: 'À 0.10 CHF',
  FIFTY_CENTS: 'À 0.50 CHF',
};

/** Règles d'arrondi proposées, dans l'ordre d'affichage. */
export const ROUNDING_RULES: readonly RoundingRule[] = ['CENT', 'FIVE_CENTS', 'TEN_CENTS', 'FIFTY_CENTS'];

function isRoundingRule(v: string): v is RoundingRule {
  return (ROUNDING_RULES as readonly string[]).includes(v);
}

/** Champs éditables par l'administrateur (brouillon du formulaire ; `null` = champ vide). */
export interface SettingsDraft {
  mjsAddress: AppSettings['mjsAddress'] | null;
  fuelPricePerLiterCents: number | null;
  weeksPerYear: number | null;
  daysPerWeek: number | null;
  vacationWeeks: number | null;
  extraDaysOff: number | null;
  workingDaysMode: AppSettings['workingDaysMode'];
  workingDaysManual: number | null;
  rounding: RoundingRule;
  includeParking: boolean;
  includeToll: boolean;
  /** Plafond du parking annuel activé (interrupteur « Aucun plafond » = false). */
  parkingCapEnabled: boolean;
  /** Montant du plafond (centimes) saisi ; ignoré si `parkingCapEnabled` est faux. */
  maxAnnualParkingCostCents: number | null;
}

export type SettingsKey = keyof SettingsDraft;

/** Champs du brouillon qui décrivent ensemble `AppSettings.maxAnnualParkingCostCents`. */
const PARKING_CAP_DRAFT_KEYS: ReadonlySet<SettingsKey> = new Set<SettingsKey>(['parkingCapEnabled', 'maxAnnualParkingCostCents']);

/** Plafond maximal accepté (1’000’000 CHF/an) — garde-fou de saisie, cohérent avec les Security Rules. */
export const MAX_PARKING_CAP_CENTS = 100_000_000;

/** Plafond effectif du brouillon : null = aucun plafond (ou montant non saisi). */
export function draftParkingCap(d: Pick<SettingsDraft, 'parkingCapEnabled' | 'maxAnnualParkingCostCents'>): number | null {
  return d.parkingCapEnabled ? d.maxAnnualParkingCostCents : null;
}
export type EditableSettings = Omit<AppSettings, 'updatedAt' | 'updatedBy'>;

export function draftFromSettings(s: AppSettings): SettingsDraft {
  return {
    mjsAddress: s.mjsAddress,
    fuelPricePerLiterCents: s.fuelPricePerLiterCents,
    weeksPerYear: s.weeksPerYear,
    daysPerWeek: s.daysPerWeek,
    vacationWeeks: s.vacationWeeks,
    extraDaysOff: s.extraDaysOff,
    workingDaysMode: s.workingDaysMode,
    workingDaysManual: s.workingDaysManual,
    rounding: s.rounding,
    includeParking: s.includeParking,
    includeToll: s.includeToll,
    parkingCapEnabled: s.maxAnnualParkingCostCents !== null,
    maxAnnualParkingCostCents: s.maxAnnualParkingCostCents,
  };
}

export type SettingsErrors = Partial<Record<SettingsKey, string>>;

const isInt = (v: number | null): v is number => v !== null && Number.isInteger(v);

/** Validation métier du brouillon (bornes raisonnables, cohérence des jours travaillés). */
export function validateSettings(d: SettingsDraft): SettingsErrors {
  const e: SettingsErrors = {};
  if (!d.mjsAddress) e.mjsAddress = 'Choisissez une adresse dans la liste.';
  if (d.fuelPricePerLiterCents === null || d.fuelPricePerLiterCents <= 0 || d.fuelPricePerLiterCents > 1000)
    e.fuelPricePerLiterCents = 'Saisissez un prix entre 0.01 CHF et 10.00 CHF par litre.';
  if (!isInt(d.weeksPerYear) || d.weeksPerYear < 1 || d.weeksPerYear > 53) e.weeksPerYear = 'Entre 1 et 53 semaines.';
  if (!isInt(d.daysPerWeek) || d.daysPerWeek < 1 || d.daysPerWeek > 7) e.daysPerWeek = 'Entre 1 et 7 jours.';
  if (!isInt(d.vacationWeeks) || d.vacationWeeks < 0 || d.vacationWeeks > 52) e.vacationWeeks = 'Entre 0 et 52 semaines.';
  if (!isInt(d.extraDaysOff) || d.extraDaysOff < 0 || d.extraDaysOff > 366) e.extraDaysOff = 'Entre 0 et 366 jours.';
  if (
    d.parkingCapEnabled &&
    (!isInt(d.maxAnnualParkingCostCents) || d.maxAnnualParkingCostCents < 0 || d.maxAnnualParkingCostCents > MAX_PARKING_CAP_CENTS)
  )
    e.maxAnnualParkingCostCents = 'Saisissez un plafond entre 0 et 1’000’000 CHF par an, ou choisissez « Aucun plafond ».';
  if (d.workingDaysMode === 'MANUAL') {
    if (!isInt(d.workingDaysManual) || d.workingDaysManual < 1 || d.workingDaysManual > 366)
      e.workingDaysManual = 'Entre 1 et 366 jours.';
  } else if (!e.weeksPerYear && !e.daysPerWeek && !e.vacationWeeks && !e.extraDaysOff && previewWorkingDays(d) <= 0) {
    e.extraDaysOff = 'Le nombre de jours travaillés calculé doit être positif.';
  }
  return e;
}

/** Jours travaillés de référence pour le brouillon (via `computeWorkingDays`). */
export function previewWorkingDays(d: SettingsDraft): number {
  return computeWorkingDays({
    weeksPerYear: d.weeksPerYear ?? 0,
    daysPerWeek: d.daysPerWeek ?? 0,
    vacationWeeks: d.vacationWeeks ?? 0,
    extraDaysOff: d.extraDaysOff ?? 0,
    workingDaysMode: d.workingDaysMode,
    workingDaysManual: d.workingDaysManual ?? 0,
  });
}

/** Détail lisible du calcul (mode calculé) : « 52 × 5 − (6 × 5 + 2) = 228 jours ». Résultat via `computeWorkingDays`. */
export function workingDaysFormula(d: SettingsDraft): string {
  const n = (v: number | null) => String(v ?? 0);
  const result = previewWorkingDays({ ...d, workingDaysMode: 'COMPUTED' });
  return `${n(d.weeksPerYear)} × ${n(d.daysPerWeek)} − (${n(d.vacationWeeks)} × ${n(d.daysPerWeek)} + ${n(d.extraDaysOff)}) = ${result} jours`;
}

/** Champs modifiés par rapport aux paramètres enregistrés (patch prêt pour `updateSettings`). */
export function settingsPatch(saved: AppSettings, d: SettingsDraft): Partial<EditableSettings> {
  const patch: Partial<EditableSettings> = {};
  const savedDraft = draftFromSettings(saved);
  for (const key of Object.keys(savedDraft) as SettingsKey[]) {
    if (PARKING_CAP_DRAFT_KEYS.has(key)) continue;
    if (!isSameValue(savedDraft[key], d[key]) && d[key] !== null) {
      (patch as Record<string, unknown>)[key] = d[key];
    }
  }
  // Plafond du parking : null est une valeur légitime (« aucun plafond ») ; montant vide + plafond activé = ignoré
  // (signalé par validateSettings).
  const cap = draftParkingCap(d);
  if (!(d.parkingCapEnabled && cap === null) && cap !== saved.maxAnnualParkingCostCents) {
    patch.maxAnnualParkingCostCents = cap;
  }
  return patch;
}

export function isFieldModified(saved: AppSettings, d: SettingsDraft, key: SettingsKey): boolean {
  if (PARKING_CAP_DRAFT_KEYS.has(key)) return draftParkingCap(d) !== saved.maxAnnualParkingCostCents || (d.parkingCapEnabled && d.maxAnnualParkingCostCents === null);
  return !isSameValue(draftFromSettings(saved)[key], d[key]);
}

function isSameValue(a: unknown, b: unknown): boolean {
  if (a && b && typeof a === 'object' && typeof b === 'object' && 'label' in a && 'label' in b && 'location' in a && 'location' in b) {
    const la = a.location as { lat: number; lng: number };
    const lb = b.location as { lat: number; lng: number };
    return a.label === b.label && la.lat === lb.lat && la.lng === lb.lng;
  }
  return a === b;
}

/** Exemple de référence affiché dans l'aperçu (§65 : vérifier les nouveaux calculs). */
export const EXAMPLE_TRIP = {
  roadDistanceKm: 32,
  consumptionLPer100: 6.5,
  annualParkingCostCents: 120_000,
  tollCents: 250,
} as const;

export interface ExamplePreview {
  workingDays: number;
  fuelCents: number;
  parkingDailyCents: number;
  tollCents: number;
  tripCostCents: number;
  /** Parking annuel retenu pour l'exemple, après plafonnement. */
  parkingAnnualUsedCents: number;
  /** Le plafond réduit-il le parking de l'exemple ? */
  parkingCapped: boolean;
  /** Plafond effectif (null = aucun) et part journalière maximale qui en découle. */
  parkingCapCents: number | null;
  maxParkingDailyCents: number | null;
  /** Participation exemple pour 1, 2 et 3 passagers confirmés, coefficient 1, avec l'arrondi choisi. */
  shares: Array<{ passengers: number; cents: number }>;
}

/** Calcul d'exemple avec les paramètres du brouillon — uniquement via `@/domain/pricing`. */
export function previewExample(d: SettingsDraft): ExamplePreview {
  const workingDays = previewWorkingDays(d);
  const fuelCents = calculateFuelCost(EXAMPLE_TRIP.roadDistanceKm, EXAMPLE_TRIP.consumptionLPer100, d.fuelPricePerLiterCents ?? 0);
  const parkingCapCents = draftParkingCap(d);
  const parking = applyParkingCap(EXAMPLE_TRIP.annualParkingCostCents, parkingCapCents);
  const parkingRaw = calculateParkingDailyCost(parking.usedCents, workingDays);
  const tripCostCents = calculateTripCost({
    fuelCostCents: fuelCents,
    parkingDailyCostCents: parkingRaw,
    tollCents: EXAMPLE_TRIP.tollCents,
    includeParking: d.includeParking,
    includeToll: d.includeToll,
  });
  return {
    workingDays,
    fuelCents,
    parkingDailyCents: d.includeParking ? parkingRaw : 0,
    tollCents: d.includeToll ? EXAMPLE_TRIP.tollCents : 0,
    tripCostCents,
    parkingAnnualUsedCents: parking.usedCents,
    parkingCapped: d.includeParking && parking.capped,
    parkingCapCents,
    maxParkingDailyCents: parkingCapCents === null ? null : calculateParkingDailyCost(parkingCapCents, workingDays),
    shares: [1, 2, 3].map((n) => ({ passengers: n, cents: calculatePassengerShare(tripCostCents, n, 1, d.rounding) })),
  };
}

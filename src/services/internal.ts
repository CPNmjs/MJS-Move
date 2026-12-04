/**
 * Utilitaires internes aux services (non exportés par `@/services`) :
 * références de collections, conversions Timestamp ↔ Date, mapping d'erreurs, pagination.
 */
import { FirebaseError } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { AppError, type Page } from './contracts';
import type {
  Address,
  AppSettings,
  AuditLog,
  Booking,
  GeoPoint,
  Payment,
  PublicProfile,
  Ride,
  RideSnapshot,
  RoundingRule,
  UserPrivate,
  VehicleProfile,
} from '../domain/types';

export const PAGE_SIZE = 20;

export const COL = {
  users: 'users',
  publicProfiles: 'publicProfiles',
  rides: 'rides',
  bookings: 'bookings',
  payments: 'payments',
  appSettings: 'appSettings',
  auditLogs: 'auditLogs',
} as const;

export const SETTINGS_DOC_ID = 'global';

export const colRef = (name: (typeof COL)[keyof typeof COL]) => collection(db, name);
export const docRef = (name: (typeof COL)[keyof typeof COL], id: string) => doc(db, name, id);

export const bookingIdFor = (rideId: string, passengerId: string) => `${rideId}_${passengerId}`;

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new AppError('NOT_ALLOWED', 'Vous devez être connecté.');
  return uid;
}

export async function getCurrentUser(): Promise<UserPrivate> {
  const uid = requireUid();
  const snap = await getDoc(docRef(COL.users, uid)).catch(rethrow);
  if (!snap.exists()) throw new AppError('NOT_ALLOWED', 'Profil utilisateur introuvable.');
  return toUserPrivate(snap);
}

// ---------------------------------------------------------------------------
// Erreurs
// ---------------------------------------------------------------------------

/** Convertit toute erreur (Firebase, réseau…) en AppError lisible. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof FirebaseError) {
    switch (err.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-login-credentials':
        return new AppError('NOT_ALLOWED', 'Email ou mot de passe incorrect.');
      case 'auth/email-already-in-use':
        return new AppError('NOT_ALLOWED', 'Un compte existe déjà avec cet email.');
      case 'auth/weak-password':
        return new AppError('NOT_ALLOWED', 'Mot de passe trop faible (6 caractères minimum).');
      case 'auth/invalid-email':
        return new AppError('NOT_ALLOWED', 'Adresse email invalide.');
      case 'auth/user-disabled':
        return new AppError('NOT_ALLOWED', 'Ce compte est désactivé.');
      case 'auth/too-many-requests':
        return new AppError('NOT_ALLOWED', 'Trop de tentatives. Réessayez dans quelques minutes.');
      case 'auth/network-request-failed':
      case 'unavailable':
      case 'deadline-exceeded':
        return new AppError('NETWORK', 'Connexion impossible. Vérifiez votre réseau et réessayez.');
      case 'permission-denied':
      case 'unauthenticated':
        return new AppError('NOT_ALLOWED', "Action non autorisée.");
      case 'not-found':
        return new AppError('UNKNOWN', 'Élément introuvable.');
      case 'failed-precondition':
        // Index Firestore manquant ou en construction : ce n'est pas un conflit de données.
        if (/index/i.test(err.message)) {
          if (import.meta.env.DEV) console.error('[firestore] index manquant :', err.message);
          return new AppError('UNKNOWN', 'Données momentanément indisponibles (configuration en cours). Réessayez plus tard.');
        }
        return new AppError('UNKNOWN', 'Les données ont changé entre-temps, veuillez réessayer.');
      case 'aborted':
        return new AppError('UNKNOWN', 'Les données ont changé entre-temps, veuillez réessayer.');
      default:
        return new AppError('UNKNOWN', `Erreur inattendue (${err.code}).`);
    }
  }
  if (err instanceof TypeError) {
    // fetch() lève TypeError en cas d'échec réseau
    return new AppError('NETWORK', 'Connexion impossible. Vérifiez votre réseau et réessayez.');
  }
  return new AppError('UNKNOWN', err instanceof Error ? err.message : 'Erreur inattendue.');
}

export function rethrow(err: unknown): never {
  throw toAppError(err);
}

/** Exécute `fn` et convertit toute erreur en AppError. */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw toAppError(err);
  }
}

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

export function toDate(value: unknown): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'number' || typeof value === 'string') return new Date(value);
  // serverTimestamp() en attente d'écriture (snapshot local) → maintenant.
  return new Date();
}

export function toDateOrNull(value: unknown): Date | null {
  return value === null || value === undefined ? null : toDate(value);
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const rec = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {};

export function toGeoPoint(v: unknown): GeoPoint {
  const r = rec(v);
  return { lat: num(r.lat), lng: num(r.lng) };
}

export function toAddress(v: unknown): Address {
  const r = rec(v);
  return {
    label: str(r.label),
    city: str(r.city),
    postcode: str(r.postcode),
    location: toGeoPoint(r.location),
  };
}

function toVehicle(v: unknown): VehicleProfile {
  const r = rec(v);
  return {
    label: strOrNull(r.label),
    consumptionLPer100: numOrNull(r.consumptionLPer100),
    maxPassengers: numOrNull(r.maxPassengers),
    annualParkingCostCents: numOrNull(r.annualParkingCostCents),
  };
}

export function emptyVehicle(): VehicleProfile {
  return { label: null, consumptionLPer100: null, maxPassengers: null, annualParkingCostCents: null };
}

type Snap = DocumentSnapshot<DocumentData> | QueryDocumentSnapshot<DocumentData>;

export function toUserPrivate(snap: Snap): UserPrivate {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    firstName: str(d.firstName),
    lastName: str(d.lastName),
    email: str(d.email),
    phone: strOrNull(d.phone),
    homeAddress: d.homeAddress ? toAddress(d.homeAddress) : null,
    homeAddressUpdatedAt: toDateOrNull(d.homeAddressUpdatedAt),
    role: d.role === 'ADMIN' ? 'ADMIN' : 'USER',
    active: d.active === true,
    // Champ absent (comptes antérieurs à la migration) → null.
    approvedAt: toDateOrNull(d.approvedAt),
    vehicle: d.vehicle ? toVehicle(d.vehicle) : emptyVehicle(),
    lastTollCents: numOrNull(d.lastTollCents),
    createdAt: toDate(d.createdAt),
  };
}

export function toPublicProfile(snap: Snap): PublicProfile {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    firstName: str(d.firstName),
    lastName: str(d.lastName),
    initials: str(d.initials),
    city: str(d.city),
    vehicleLabel: strOrNull(d.vehicleLabel),
    active: d.active === true,
  };
}

const ROUNDING_RULES: readonly RoundingRule[] = ['CENT', 'FIVE_CENTS', 'TEN_CENTS', 'FIFTY_CENTS'];

/** Règle d'arrondi lue en base ; valeur inconnue → 'CENT'. */
function toRounding(v: unknown): RoundingRule {
  return typeof v === 'string' && (ROUNDING_RULES as readonly string[]).includes(v) ? (v as RoundingRule) : 'CENT';
}

/** Plafond du parking annuel lu en base : entier ≥ 0, sinon null (pas de plafond). */
export function toParkingCap(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
}

export function toSettings(snap: Snap): AppSettings {
  const d = snap.data() ?? {};
  const rounding = toRounding(d.rounding);
  return {
    mjsAddress: toAddress(d.mjsAddress),
    fuelPricePerLiterCents: num(d.fuelPricePerLiterCents),
    weeksPerYear: num(d.weeksPerYear),
    daysPerWeek: num(d.daysPerWeek),
    vacationWeeks: num(d.vacationWeeks),
    extraDaysOff: num(d.extraDaysOff),
    workingDaysMode: d.workingDaysMode === 'MANUAL' ? 'MANUAL' : 'COMPUTED',
    workingDaysManual: num(d.workingDaysManual),
    rounding,
    includeParking: d.includeParking !== false,
    includeToll: d.includeToll !== false,
    // Champ absent (documents antérieurs au plafond) ou invalide → pas de plafond.
    maxAnnualParkingCostCents: toParkingCap(d.maxAnnualParkingCostCents),
    updatedAt: toDate(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

function toSnapshot(v: unknown): RideSnapshot {
  const r = rec(v);
  const rounding = toRounding(r.rounding);
  return {
    fuelPriceUsedCents: num(r.fuelPriceUsedCents),
    workingDaysUsed: num(r.workingDaysUsed),
    annualParkingCostUsedCents: num(r.annualParkingCostUsedCents),
    // Snapshots antérieurs au plafond (champ absent) → false.
    parkingCapApplied: r.parkingCapApplied === true,
    consumptionUsed: num(r.consumptionUsed),
    roadDistanceKm: num(r.roadDistanceKm),
    tollUsedCents: num(r.tollUsedCents),
    fuelCostCents: num(r.fuelCostCents),
    parkingDailyCostCents: num(r.parkingDailyCostCents),
    calculatedTripCostCents: num(r.calculatedTripCostCents),
    rounding,
    distanceSource: r.distanceSource === 'ESTIMATED' ? 'ESTIMATED' : 'ROUTING',
  };
}

function toNumberRecord(v: unknown): Record<string, number> | null {
  if (v === null || v === undefined || typeof v !== 'object') return null;
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = num(val);
  return out;
}

export function toRide(snap: Snap): Ride {
  const d = snap.data() ?? {};
  const dep = rec(d.departure);
  const dest = rec(d.destination);
  const status = d.status === 'COMPLETED' || d.status === 'CANCELLED' ? d.status : 'OPEN';
  return {
    id: snap.id,
    driverId: str(d.driverId),
    driverName: str(d.driverName),
    driverInitials: str(d.driverInitials),
    vehicleLabel: strOrNull(d.vehicleLabel),
    departure: { label: str(dep.label), city: str(dep.city), location: toGeoPoint(dep.location) },
    destination: {
      label: str(dest.label),
      city: str(dest.city),
      location: toGeoPoint(dest.location),
      isMjs: dest.isMjs === true,
    },
    departureAt: toDate(d.departureAt),
    dayKey: str(d.dayKey),
    seatsTotal: num(d.seatsTotal),
    seatsTaken: num(d.seatsTaken),
    pendingCount: num(d.pendingCount),
    snapshot: toSnapshot(d.snapshot),
    status,
    recurrenceGroupId: strOrNull(d.recurrenceGroupId),
    finalShares: toNumberRecord(d.finalShares),
    createdAt: toDate(d.createdAt),
    completedAt: toDateOrNull(d.completedAt),
    cancelledAt: toDateOrNull(d.cancelledAt),
  };
}

export function toBooking(snap: Snap): Booking {
  const d = snap.data() ?? {};
  const s = d.status;
  const status = s === 'CONFIRMED' || s === 'REJECTED' || s === 'CANCELLED' ? s : 'PENDING';
  return {
    id: snap.id,
    rideId: str(d.rideId),
    driverId: str(d.driverId),
    passengerId: str(d.passengerId),
    passengerName: str(d.passengerName),
    passengerInitials: str(d.passengerInitials),
    passengerCity: str(d.passengerCity),
    distanceToDepartureKm: num(d.distanceToDepartureKm),
    coefficient: num(d.coefficient),
    // Absent (anciens docs) / invalide → HOME.
    coefficientBasis: d.coefficientBasis === 'MEETING_POINT' ? 'MEETING_POINT' : 'HOME',
    status,
    createdAt: toDate(d.createdAt),
    decidedAt: toDateOrNull(d.decidedAt),
  };
}

export function toPayment(snap: Snap): Payment {
  const d = snap.data() ?? {};
  const status = d.status === 'RECEIVED' || d.status === 'CANCELLED' ? d.status : 'PENDING';
  return {
    id: snap.id,
    rideId: str(d.rideId),
    bookingId: str(d.bookingId),
    driverId: str(d.driverId),
    passengerId: str(d.passengerId),
    driverName: str(d.driverName),
    passengerName: str(d.passengerName),
    rideDate: toDate(d.rideDate),
    rideLabel: str(d.rideLabel),
    amountCents: num(d.amountCents),
    status,
    createdAt: toDate(d.createdAt),
    receivedAt: toDateOrNull(d.receivedAt),
    cancelledAt: toDateOrNull(d.cancelledAt),
  };
}

export function toAuditLog(snap: Snap): AuditLog {
  const d = snap.data() ?? {};
  const details: AuditLog['details'] = {};
  for (const [k, v] of Object.entries(rec(d.details))) {
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') details[k] = v;
  }
  return {
    id: snap.id,
    action: str(d.action) as AuditLog['action'],
    actorId: str(d.actorId),
    targetId: str(d.targetId),
    details,
    createdAt: toDate(d.createdAt),
  };
}

// ---------------------------------------------------------------------------
// Divers
// ---------------------------------------------------------------------------

export function initialsOf(firstName: string, lastName: string): string {
  return `${firstName.trim().charAt(0)}${lastName.trim().charAt(0)}`.toUpperCase();
}

/** "Prénom N." */
export function shortName(firstName: string, lastName: string): string {
  const l = lastName.trim().charAt(0).toUpperCase();
  return l ? `${firstName.trim()} ${l}.` : firstName.trim();
}

export function fullName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.trim();
}

/** Construit une Page à partir des documents récupérés (limit = PAGE_SIZE + 0). */
export function toPage<T>(docs: QueryDocumentSnapshot<DocumentData>[], map: (s: Snap) => T, pageSize = PAGE_SIZE): Page<T> {
  const last = docs[docs.length - 1];
  return { items: docs.map(map), nextCursor: docs.length === pageSize && last ? last : null };
}

export function isCursor(c: unknown): c is QueryDocumentSnapshot<DocumentData> {
  return c !== null && c !== undefined && typeof c === 'object' && 'ref' in c && 'data' in c;
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

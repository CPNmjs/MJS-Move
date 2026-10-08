/**
 * MJS Move — CONTRAT des services consommés par l'UI.
 * Implémenté par l'agent "backend" dans src/services/*.ts et réexporté par src/services/index.ts.
 * L'UI n'importe QUE depuis `@/services` (jamais firebase directement).
 * Toute modification de signature doit être annoncée dans docs/COORDINATION.md.
 */
import type {
  Address,
  AppSettings,
  AuditLog,
  Booking,
  Payment,
  PublicProfile,
  Ride,
  UserPrivate,
  VehicleProfile,
} from '../domain/types';

export interface Page<T> {
  items: T[];
  /** Curseur opaque à repasser pour la page suivante ; null = fin. */
  nextCursor: unknown | null;
}

export interface AuthService {
  /** Écoute la session ; renvoie la fonction de désabonnement. */
  onSession(cb: (user: UserPrivate | null) => void): () => void;
  signUp(input: { firstName: string; lastName: string; email: string; password: string }): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
}

export interface ProfileService {
  updateProfile(patch: Partial<Pick<UserPrivate, 'firstName' | 'lastName' | 'phone'>>): Promise<void>;
  setHomeAddress(address: Address): Promise<void>;
  updateVehicle(vehicle: VehicleProfile): Promise<void>;
  getPublicProfile(uid: string): Promise<PublicProfile | null>;
}

export interface GeoService {
  /** Autocomplétion (API Adresse IGN / Géoplateforme). Debounce côté UI. */
  searchAddress(query: string, signal?: AbortSignal): Promise<Address[]>;
  /** Distance routière en km. Fallback : vol d'oiseau × 1,3 avec source 'ESTIMATED'. */
  roadDistanceKm(from: Address['location'], to: Address['location']): Promise<{ km: number; source: 'ROUTING' | 'ESTIMATED' }>;
}

export interface SettingsService {
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<Omit<AppSettings, 'updatedAt' | 'updatedBy'>>): Promise<void>; // ADMIN
}

export interface RideDraft {
  departure: Address;
  destination: Address;
  destinationIsMjs: boolean;
  /** Une date (trajet unique) ou plusieurs (occurrences d'un trajet récurrent, déjà dépliées). */
  departureDates: Date[];
  seatsTotal: number;
  tollCents: number;
  roadDistanceKm: number;
  distanceSource: 'ROUTING' | 'ESTIMATED';
}

export interface RideSearchResult {
  ride: Ride;
  /** Distance vol d'oiseau domicile passager -> départ (km). */
  distanceKm: number;
  coefficient: number;
  estimatedShareCents: number;
  myBooking: Booking | null;
}

export interface RideService {
  /** Crée un trajet par date (snapshot des paramètres au moment de la publication). Renvoie les ids. */
  publishRides(draft: RideDraft): Promise<string[]>;
  getRide(rideId: string): Promise<Ride | null>;
  /** Trajets OPEN à venir, d'autres conducteurs, triés par distance croissante depuis le domicile. */
  searchRides(params: { fromDate: Date; toDate: Date; destinationIsMjsOnly?: boolean }): Promise<RideSearchResult[]>;
  /** Trajets du conducteur courant (paginé, plus récents d'abord ou à venir). */
  listMyRidesAsDriver(params: { upcoming: boolean; cursor?: unknown }): Promise<Page<Ride>>;
  updateRideToll(rideId: string, tollCents: number): Promise<void>; // OPEN uniquement, recalcule le snapshot
  cancelRide(rideId: string): Promise<void>;
  /** Clôture : fige les parts, crée les paiements PENDING (batch atomique). */
  completeRide(rideId: string): Promise<void>;
}

export interface BookingService {
  requestSeat(rideId: string): Promise<void>; // passager
  cancelMyBooking(rideId: string): Promise<void>; // passager, ride OPEN
  /** Transaction : refuse si plus de place (erreur code 'RIDE_FULL'). */
  acceptBooking(bookingId: string): Promise<void>;
  rejectBooking(bookingId: string): Promise<void>;
  listBookingsForRide(rideId: string): Promise<Booking[]>; // conducteur
  listMyBookings(params: { upcoming: boolean }): Promise<Array<{ booking: Booking; ride: Ride }>>; // passager
  /** Nb de demandes PENDING sur mes trajets (conducteur). */
  countPendingRequestsForMe(): Promise<number>;
}

export interface PaymentTotals {
  pendingCents: number;
  receivedCents: number;
  cancelledCents: number;
  totalCents: number; // pending + received
}

export interface PaymentService {
  listAsDriver(params: { cursor?: unknown }): Promise<Page<Payment>>;
  listAsPassenger(params: { cursor?: unknown }): Promise<Page<Payment>>;
  totalsAsDriver(): Promise<PaymentTotals>;
  totalsAsPassenger(): Promise<PaymentTotals>;
  markReceived(paymentIds: string[]): Promise<void>; // conducteur, batch
  cancelPayment(paymentId: string): Promise<void>; // conducteur
}

export interface AdminService {
  listUsers(params: { cursor?: unknown }): Promise<Page<UserPrivate>>;
  /**
   * Comptes en attente de validation (jamais validés : active == false ET approvedAt == null),
   * plus anciens d'abord, max 50. Un compte désactivé (approvedAt != null) n'en fait pas partie.
   */
  listPendingUsers(): Promise<UserPrivate[]>;
  /** Nombre de comptes en attente de validation (agrégat count, pas de lecture). */
  countPendingUsers(): Promise<number>;
  /** active=true : valide (1re fois → pose approvedAt) ou réactive ; active=false : désactive. */
  setUserActive(uid: string, active: boolean): Promise<void>;
  /**
   * Noms lisibles "Prénom N." pour des uid (auteurs/cibles de l'audit…), via publicProfiles,
   * par lots de 30 avec cache mémoire. Les uid inconnus (supprimés, "admin-script"…) sont absents du résultat.
   */
  resolveDisplayNames(uids: string[]): Promise<Record<string, string>>;
  setUserRole(uid: string, role: UserPrivate['role']): Promise<void>;
  listRides(params: { status?: Ride['status']; cursor?: unknown }): Promise<Page<Ride>>;
  dashboardStats(): Promise<{
    users: number;
    activeDrivers: number;
    openRides: number;
    bookings: number;
    fillRate: number; // 0..1
    co2SavedKg: number; // indicateur RSE indicatif
  }>;
  listAuditLogs(params: { cursor?: unknown }): Promise<Page<AuditLog>>;
}

/** Erreur métier typée, à afficher via toast. */
export class AppError extends Error {
  readonly code:
    | 'RIDE_FULL'
    | 'ALREADY_REQUESTED'
    | 'RIDE_NOT_OPEN'
    | 'NOT_ALLOWED'
    | 'NETWORK'
    | 'INVALID_ADDRESS'
    | 'MISSING_VEHICLE'
    | 'ROUTING_UNAVAILABLE'
    | 'UNKNOWN';
  constructor(code: AppError['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'AppError';
  }
}

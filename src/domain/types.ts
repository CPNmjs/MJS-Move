/**
 * MJS Move — modèle de données partagé (CONTRAT).
 * Toute modification de ce fichier doit être annoncée dans docs/COORDINATION.md.
 *
 * Conventions :
 * - Montants en centimes entiers (`*Cents`).
 * - Distances en kilomètres (number, décimal).
 * - Dates : `Timestamp` Firestore côté stockage ; les services exposent des `Date` JS.
 * - Les identifiants de documents sont exposés dans le champ `id`.
 */

export type Role = 'USER' | 'ADMIN';

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Adresse normalisée issue du géocodage. */
export interface Address {
  label: string; // libellé complet normalisé
  city: string; // commune — seule info affichée publiquement ("zone de départ")
  postcode: string;
  location: GeoPoint;
}

/** Profil public, lisible par tout utilisateur authentifié. Collection `publicProfiles/{uid}`. */
export interface PublicProfile {
  id: string; // = uid
  firstName: string;
  lastName: string;
  initials: string;
  city: string; // commune du domicile uniquement
  vehicleLabel: string | null;
  active: boolean;
}

/** Profil véhicule (stocké dans users/{uid}.vehicle). */
export interface VehicleProfile {
  label: string | null; // marque / modèle facultatif
  consumptionLPer100: number | null;
  maxPassengers: number | null;
  annualParkingCostCents: number | null;
}

/** Données privées. Collection `users/{uid}` — lisible uniquement par le propriétaire et les ADMIN. */
export interface UserPrivate {
  id: string; // = uid
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  homeAddress: Address | null; // obligatoire après onboarding
  role: Role;
  active: boolean;
  /**
   * Date de la première validation par un ADMIN (posée une seule fois, jamais écrasée).
   * null = jamais validé. En attente = !active && approvedAt == null ; désactivé = !active && approvedAt != null.
   */
  approvedAt: Date | null;
  vehicle: VehicleProfile;
  lastTollCents: number | null; // dernier péage saisi (pré-remplissage)
  createdAt: Date;
}

/** Règle d'arrondi des parts passager (montants en CHF) : 0,01 / 0,05 / 0,10 / 0,50 CHF. */
export type RoundingRule = 'CENT' | 'FIVE_CENTS' | 'TEN_CENTS' | 'FIFTY_CENTS';

/** Document unique `appSettings/global`. Seul un ADMIN écrit. */
export interface AppSettings {
  mjsAddress: Address;
  fuelPricePerLiterCents: number; // 200 = 2,00 CHF/L
  weeksPerYear: number; // 52
  daysPerWeek: number; // 5
  vacationWeeks: number; // 6
  extraDaysOff: number; // 2
  workingDaysMode: 'COMPUTED' | 'MANUAL';
  workingDaysManual: number; // 228
  rounding: RoundingRule;
  includeParking: boolean; // activation/désactivation de certains coûts
  includeToll: boolean;
  updatedAt: Date;
  updatedBy: string;
}

export type RideStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED';

/** Paramètres figés à la publication (§18). */
export interface RideSnapshot {
  fuelPriceUsedCents: number;
  workingDaysUsed: number;
  annualParkingCostUsedCents: number;
  consumptionUsed: number;
  roadDistanceKm: number;
  tollUsedCents: number;
  fuelCostCents: number;
  parkingDailyCostCents: number;
  calculatedTripCostCents: number;
  rounding: RoundingRule;
  distanceSource: 'ROUTING' | 'ESTIMATED'; // ESTIMATED = fallback vol d'oiseau × facteur si API routage KO
}

/**
 * Collection `rides/{rideId}` — lisible par tout utilisateur authentifié.
 * Le point de départ est arrondi (~100 m, 3 décimales) pour ne pas exposer une adresse exacte.
 */
export interface Ride {
  id: string;
  driverId: string;
  driverName: string; // dénormalisé : "Prénom N."
  driverInitials: string;
  vehicleLabel: string | null;
  departure: { label: string; city: string; location: GeoPoint }; // location arrondie
  destination: { label: string; city: string; location: GeoPoint; isMjs: boolean };
  departureAt: Date;
  dayKey: string; // 'YYYY-MM-DD' (Europe/Zurich) pour requêtes par jour
  seatsTotal: number;
  seatsTaken: number; // nb de passagers CONFIRMED — maintenu en transaction
  pendingCount: number;
  snapshot: RideSnapshot;
  status: RideStatus;
  recurrenceGroupId: string | null; // occurrences d'un même trajet récurrent
  /** Figé à la clôture. */
  finalShares: Record<string, number> | null; // bookingId -> amountCents
  createdAt: Date;
  completedAt: Date | null;
  cancelledAt: Date | null;
}

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';

/**
 * Collection `bookings/{bookingId}` avec bookingId = `${rideId}_${passengerId}` (empêche les doublons).
 * Lisible par le passager et le conducteur concernés.
 */
export interface Booking {
  id: string;
  rideId: string;
  driverId: string;
  passengerId: string;
  passengerName: string;
  passengerInitials: string;
  passengerCity: string;
  /** Distance vol d'oiseau domicile passager -> départ conducteur (km). */
  distanceToDepartureKm: number;
  /** Coefficient §20, borné [0,1], calculé à la demande. */
  coefficient: number;
  status: BookingStatus;
  createdAt: Date;
  decidedAt: Date | null;
}

export type PaymentStatus = 'PENDING' | 'RECEIVED' | 'CANCELLED';

/** Collection `payments/{paymentId}` avec paymentId = bookingId. Créé à la clôture du trajet. */
export interface Payment {
  id: string;
  rideId: string;
  bookingId: string;
  driverId: string;
  passengerId: string;
  driverName: string;
  passengerName: string;
  rideDate: Date;
  rideLabel: string; // ex. "Annemasse → MJS"
  amountCents: number;
  status: PaymentStatus;
  createdAt: Date;
  receivedAt: Date | null;
  cancelledAt: Date | null;
}

export type AuditAction =
  | 'BOOKING_ACCEPTED'
  | 'BOOKING_REJECTED'
  | 'RIDE_CANCELLED'
  | 'RIDE_COMPLETED'
  | 'PAYMENT_RECEIVED'
  | 'PAYMENT_CANCELLED'
  | 'SETTINGS_UPDATED'
  | 'USER_UPDATED';

/** Collection `auditLogs/{id}` — append-only, lisible par ADMIN. */
export interface AuditLog {
  id: string;
  action: AuditAction;
  actorId: string;
  targetId: string;
  details: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

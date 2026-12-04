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
  /** Dernier CHANGEMENT de domicile (null : jamais changé depuis la première saisie). Réservation possible 24 h après. */
  homeAddressUpdatedAt?: Date | null;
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
  /**
   * Plafond (anti-fraude) du coût ANNUEL de parking pris en compte dans le calcul, en centimes.
   * null = pas de plafond. Champ absent dans un document existant → lu comme null.
   * Appliqué aux NOUVEAUX trajets (snapshot) ; vérifié par les Security Rules à la publication.
   */
  maxAnnualParkingCostCents: number | null;
  updatedAt: Date;
  updatedBy: string;
}

export type RideStatus = 'OPEN' | 'COMPLETED' | 'CANCELLED';

/** Paramètres figés à la publication (§18). */
export interface RideSnapshot {
  fuelPriceUsedCents: number;
  workingDaysUsed: number;
  /** Coût annuel de parking RETENU, APRÈS plafonnement éventuel (`AppSettings.maxAnnualParkingCostCents`). */
  annualParkingCostUsedCents: number;
  /**
   * true si le coût déclaré par le conducteur dépassait le plafond MJS et a été ramené au plafond.
   * Snapshots antérieurs (champ absent) → lu comme false.
   */
  parkingCapApplied: boolean;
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
  /**
   * Coefficient §20, borné [0,1] = dist(prise en charge → destination) / dist(départ conducteur → destination).
   * Prise en charge = point de RDV convenu s'il existe (recalculé à chaque acceptation tant que le trajet est OPEN),
   * sinon domicile du passager (calcul à la demande).
   */
  coefficient: number;
  /** Base du coefficient. Absent sur les anciens docs → 'HOME'. */
  coefficientBasis: 'HOME' | 'MEETING_POINT';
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

/**
 * Collection `conversations/{conversationId}` avec conversationId = `${rideId}_${passengerId}`
 * (même clé que le booking : une conversation par trajet et par passager).
 * Lisible/écrivable uniquement par les 2 participants (pas d'accès ADMIN : messages privés).
 * Créée par le passager (depuis la fiche trajet, avant ou après sa demande) ou par le conducteur
 * si un booking existe pour ce passager.
 */
export interface Conversation {
  id: string;
  rideId: string;
  driverId: string;
  passengerId: string;
  participantIds: [string, string]; // [driverId, passengerId] — pour `array-contains`
  driverName: string; // "Prénom N." dénormalisé
  passengerName: string;
  rideLabel: string; // ex. "Saint-Julien → MJS"
  rideDepartureAt: Date;
  lastMessageText: string | null; // aperçu (≤ 120 car.) ; "📍 Point de rendez-vous" pour un MEETING_POINT
  lastMessageAt: Date | null;
  lastSenderId: string | null;
  /** Dernière lecture par participant (uid -> date) ; non lu = lastMessageAt > lastReadAt[uid] et lastSenderId != uid. */
  lastReadAt: Record<string, Date | null>;
  /**
   * Négociation du point de RDV. Proposition en attente de réponse : la DERNIÈRE carte MEETING_POINT envoyée
   * (une nouvelle proposition, de l'un ou l'autre, remplace la précédente). null si aucune proposition en cours.
   * Absent sur les anciens docs → null.
   */
  pendingMeetingPoint: { messageId: string; proposedBy: string } | null;
  /** Point de RDV convenu (copie figée de la proposition acceptée). Reste en place tant qu'aucun autre n'est accepté. */
  agreedMeetingPoint: AgreedMeetingPoint | null;
  createdAt: Date;
}

export interface MeetingPointDetails {
  label: string;
  location: GeoPoint; // coordonnées NON arrondies, visibles des 2 participants seulement
  at: Date | null; // heure de RDV facultative
}

export interface AgreedMeetingPoint extends MeetingPointDetails {
  messageId: string; // carte MEETING_POINT acceptée
  proposedBy: string;
  acceptedBy: string; // l'autre participant (jamais le proposant)
  agreedAt: Date;
}

/**
 * - TEXT : message libre.
 * - MEETING_POINT : proposition (ou contre-proposition si `refMessageId` pointe la proposition précédente).
 * - MEETING_POINT_ACCEPTED : message système créé par celui qui accepte ; `refMessageId` = carte acceptée.
 */
export type MessageKind = 'TEXT' | 'MEETING_POINT' | 'MEETING_POINT_ACCEPTED';

/** Statut d'affichage d'une carte MEETING_POINT, dérivé de la conversation (les messages restent immuables). */
export type MeetingPointStatus = 'PENDING' | 'ACCEPTED' | 'SUPERSEDED';

/** Sous-collection `conversations/{id}/messages/{messageId}` — immuable (ni update ni delete). */
export interface ChatMessage {
  id: string;
  senderId: string;
  kind: MessageKind;
  text: string; // 1..1000 caractères (TEXT) ; note facultative 0..300 (MEETING_POINT) ; vide (MEETING_POINT_ACCEPTED)
  /** MEETING_POINT : lieu proposé ; MEETING_POINT_ACCEPTED : copie du lieu accepté ; sinon null. */
  meetingPoint: MeetingPointDetails | null;
  /** Contre-proposition / acceptation : id de la carte MEETING_POINT visée ; sinon null. Absent → null. */
  refMessageId: string | null;
  createdAt: Date;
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

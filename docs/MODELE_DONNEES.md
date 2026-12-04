# Modèle de données Firestore

Source de vérité des types : `src/domain/types.ts`. Noms de collections : `COL` dans `src/services/internal.ts`. Règles : `firestore.rules` (expliquées dans [SECURITE_FIRESTORE.md](./SECURITE_FIRESTORE.md)). Index : `firestore.indexes.json`.

## Conventions

- **Montants** en centimes entiers (`*Cents`) ; en **francs suisses (CHF)** ; affichage Intl `fr-CH` (`formatMoney` → « 4.16 CHF », apostrophe des milliers « 1'234.56 CHF »).
- **Distances** en km (décimal).
- **Dates** : `Timestamp` Firestore en stockage ; les services exposent des `Date`. Horodatages d'écriture via `serverTimestamp()` (les rules exigent `== request.time`).
- **`id`** des types = identifiant du document (non stocké dans le document).
- Champs techniques stockés en plus des types TypeScript (non exposés à l'UI) : `bookings.rideDepartureAt`, `rides.passengerKm`.
- Aucune suppression côté client (`allow delete: if false` partout) : on change un **statut**.

## Vue d'ensemble

```mermaid
erDiagram
  users ||--|| publicProfiles : "même uid"
  users ||--o{ rides : "driverId"
  rides ||--o{ bookings : "rideId"
  users ||--o{ bookings : "passengerId"
  bookings ||--o| payments : "paymentId = bookingId"
  appSettings ||--o{ rides : "snapshot figé à la publication"
  users ||--o{ auditLogs : "actorId"
  rides ||--o{ conversations : "rideId"
  bookings ||--o| conversations : "même id {rideId}_{passengerId}"
  conversations ||--o{ messages : "sous-collection"
```

| Collection | ID du document | Lecture | Écriture |
|---|---|---|---|
| `users` | `uid` Firebase Auth | propriétaire, ADMIN | propriétaire (profil), ADMIN (rôle / actif) |
| `publicProfiles` | `uid` | tout utilisateur actif (get) ; listing ADMIN | propriétaire, ADMIN (`active`) |
| `rides` | auto | tout utilisateur actif | conducteur ; passager (compteurs seulement) ; ADMIN (annulation) |
| `bookings` | **`{rideId}_{passengerId}`** (déterministe) | passager, conducteur, ADMIN | passager, conducteur, ADMIN (clôture) |
| `payments` | **`= bookingId`** (déterministe) | conducteur, passager, ADMIN | conducteur uniquement |
| `appSettings` | **`global`** (document unique) | tout utilisateur actif | ADMIN (+ script de seed) |
| `auditLogs` | auto | ADMIN | création par l'acteur ; immuable |
| `conversations` | **`{rideId}_{passengerId}`** (= id du booking) | les 2 participants uniquement (**pas d'ADMIN**) | participants (aperçu, lecture, point de RDV) |
| `conversations/{id}/messages` | auto | les 2 participants uniquement | création par l'expéditeur ; immuables |

« Utilisateur actif » = authentifié **et** `users/{uid}.active == true`, c'est-à-dire **validé par un ADMIN**. Un compte en attente ne lit que son propre `users/{uid}`.

Cycle de vie d'un compte : inscription → `active = false`, `approvedAt = null` (en attente) → validation ADMIN → `active = true`, `approvedAt` posé → désactivation éventuelle (`active = false`, `approvedAt` conservé : « désactivé » ≠ « en attente »). Le premier ADMIN est bootstrapé par `scripts/promote-admin.mjs` (`role = ADMIN`, `active = true`). Voir [SECURITE_FIRESTORE.md §5](./SECURITE_FIRESTORE.md#5-validation-des-inscriptions-par-un-admin).

---

## `users/{uid}` — données privées (`UserPrivate`)

| Champ | Type | Notes |
|---|---|---|
| `firstName`, `lastName` | string (≤ 60) | obligatoires |
| `email` | string | = e-mail du jeton Auth à la création, non modifiable |
| `phone` | string \| null | **donnée personnelle** |
| `homeAddress` | `Address` \| null | `{ label, city, postcode, location: { lat, lng } }` — **donnée personnelle**, obligatoire après l'onboarding |
| `role` | `'USER'` \| `'ADMIN'` | `USER` à la création ; modifiable par ADMIN (ou `scripts/promote-admin.mjs`) |
| `active` | boolean | **`false` à la création** (compte en attente de validation, écran d'attente) ; passe à `true` quand un ADMIN valide le compte (*Administration › Comptes en attente*) ou via `scripts/promote-admin.mjs` pour le premier ADMIN ; repassé à `false` = compte désactivé (plus aucun accès aux données partagées) |
| `approvedAt` | Timestamp \| null | **`null` à la création** (imposé par les rules) ; posé une seule fois par un ADMIN, à la 1re validation (`== request.time`, avec `active = true`), conservé ensuite (réactivation incluse). En attente = `active == false && approvedAt == null` ; désactivé = `active == false && approvedAt != null`. Les documents antérieurs sont migrés par `scripts/migrate-approvedAt.mjs` (une requête `approvedAt == null` ne trouve pas un champ absent) |
| `vehicle` | `VehicleProfile` | `{ label, consumptionLPer100, maxPassengers (0–8), annualParkingCostCents }`, champs nullables. `annualParkingCostCents` est conservé tel que déclaré ; le plafond `appSettings.maxAnnualParkingCostCents` s'applique dans le snapshot des trajets |
| `lastTollCents` | number \| null | dernier péage saisi (pré-remplissage) |
| `homeAddressUpdatedAt` | timestamp \| null (facultatif) | dernier **changement** de domicile (`request.time`, imposé par les rules ; absent/null à la première saisie). Réservation basée sur le domicile possible 24 h après |
| `createdAt` | Timestamp | serveur |

Écrit par : `authService.signUp` (batch `users` + `publicProfiles`), `profileService.*` (batch avec `publicProfiles`), `rideService.publishRides` / `updateRideToll` (`lastTollCents`), `adminService.setUserActive` / `setUserRole`.

## `publicProfiles/{uid}` — profil public (`PublicProfile`)

| Champ | Type | Notes |
|---|---|---|
| `firstName`, `lastName`, `initials` | string | dénormalisés depuis `users` |
| `city` | string | **commune** du domicile uniquement (vide avant l'onboarding) |
| `vehicleLabel` | string \| null | |
| `active` | boolean | `false` à la création, synchronisé par l'ADMIN avec `users.active` (validation / désactivation) |

Lecture document par document (`get`) uniquement pour les utilisateurs non-admin : pas d'annuaire listable.

## `rides/{rideId}` — trajets (`Ride`)

| Champ | Type | Notes |
|---|---|---|
| `driverId` | string | = uid du conducteur |
| `driverName`, `driverInitials`, `vehicleLabel` | string | dénormalisés (« Prénom N. ») |
| `departure` | `{ label, city, location }` | `location` **arrondie à 3 décimales** (~100 m, vérifié par les rules). Si le départ est à moins de 200 m du domicile, `label` = commune seulement |
| `destination` | `{ label, city, location, isMjs }` | `isMjs` = destination MJS |
| `departureAt` | Timestamp | |
| `dayKey` | string `YYYY-MM-DD` | jour en `Europe/Zurich` |
| `seatsTotal` | int 1–8 | ≤ `vehicle.maxPassengers` si renseigné |
| `seatsTaken` | int | nb de passagers CONFIRMED, maintenu **en transaction** ; rules : `seatsTaken <= seatsTotal` |
| `pendingCount` | int | nb de demandes PENDING (badge conducteur) |
| `lastDecisionId` | string (facultatif) | id de la dernière réservation décidée par le conducteur : les rules lient toute variation des compteurs par le conducteur à la décision de CETTE réservation dans le même batch |
| `snapshot` | `RideSnapshot` | paramètres figés à la publication (§18) : `fuelPriceUsedCents, workingDaysUsed, annualParkingCostUsedCents, consumptionUsed, roadDistanceKm, tollUsedCents, fuelCostCents, parkingDailyCostCents, calculatedTripCostCents, rounding, distanceSource, parkingCapApplied`. Invariant vérifié par les rules : `calculatedTripCostCents = fuelCostCents + parkingDailyCostCents + tollUsedCents`. `annualParkingCostUsedCents` = coût annuel retenu **après** plafonnement (`min(parking déclaré, appSettings.maxAnnualParkingCostCents)`) ; `parkingCapApplied` (bool) = le plafond a réduit un parking inclus dans le coût — absent sur les snapshots antérieurs (lu `false`) |
| `status` | `OPEN` → `COMPLETED` \| `CANCELLED` | |
| `recurrenceGroupId` | string \| null | commun aux occurrences d'un trajet récurrent (max 60 par publication) |
| `finalShares` | map `bookingId → cents` \| null | figé à la clôture, une entrée par passager confirmé : `applyMoneyRounding(calculatedTripCostCents ÷ seatsTaken × booking.coefficient, snapshot.rounding)` (`computeFinalShares`). Rules : entiers ≥ 0, chacun ≤ `calculatedTripCostCents ÷ seatsTaken` + 1 pas d'arrondi ; montant exact contrôlé par paiement (voir `payments`) |
| `passengerKm` | number | *technique* : `roadDistanceKm × passagers`, écrit à la clôture (agrégat CO₂ du dashboard) |
| `createdAt`, `completedAt`, `cancelledAt` | Timestamp \| null | |

Écrit par : `publishRides` (batch, une écriture par occurrence), `updateRideToll` (snapshot : seuls `tollUsedCents` et `calculatedTripCostCents` changent), transactions de `bookingService` (compteurs), `cancelRide` (transaction : trajet + réservations actives CANCELLED + audit), `completeRide` (transaction : `finalShares` + `COMPLETED` + paiements + demandes en attente CANCELLED).

## `bookings/{rideId}_{passengerId}` — demandes de place (`Booking`)

L'ID déterministe rend **impossible une double demande** ; une nouvelle demande réécrit le même document (autorisé seulement depuis `REJECTED` ou `CANCELLED`).

| Champ | Type | Notes |
|---|---|---|
| `rideId`, `driverId`, `passengerId` | string | `driverId` copié du trajet (vérifié par les rules) |
| `passengerName`, `passengerInitials`, `passengerCity` | string | |
| `distanceToDepartureKm` | number | vol d'oiseau domicile passager → départ |
| `coefficient` | number [0, 1] | coefficient de distance §20 : vol d'oiseau(prise en charge → destination) ÷ vol d'oiseau(départ → destination), borné [0, 1] (`coefficientFromPickup`) |
| `coefficientBasis` | `'HOME'` \| `'MEETING_POINT'` | point de prise en charge utilisé : domicile du passager, ou **point de RDV convenu** dans la conversation du booking. Facultatif (anciens documents / anciens clients : absent = `HOME`) |
| `status` | `PENDING` → `CONFIRMED` \| `REJECTED` \| `CANCELLED` | |
| `rideDepartureAt` | Timestamp | *technique* : copie de `ride.departureAt` pour les requêtes « mes réservations à venir » |
| `createdAt`, `decidedAt` | Timestamp \| null | |

Transitions autorisées :

| De → Vers | Par | Effet sur `rides` (même transaction) |
|---|---|---|
| ∅ / REJECTED / CANCELLED → PENDING | passager | `pendingCount + 1` (trajet OPEN, non complet, futur) |
| PENDING → CONFIRMED | conducteur | `seatsTaken + 1`, `pendingCount − 1`, refus si plein (`RIDE_FULL`) |
| PENDING → REJECTED | conducteur | `pendingCount − 1` |
| CONFIRMED → REJECTED | conducteur | `seatsTaken − 1` |
| PENDING → CANCELLED | passager | `pendingCount − 1` |
| CONFIRMED → CANCELLED | passager | `seatsTaken − 1` (libère la place) |
| PENDING/CONFIRMED → CANCELLED | conducteur / ADMIN | annulation du trajet |
| PENDING → CANCELLED | conducteur | clôture du trajet |
| PENDING / CONFIRMED (statut inchangé) : `coefficient`, `coefficientBasis` seuls | passager ou conducteur | aucun ; trajet OPEN ; dans le batch d'acceptation d'un point de RDV (voir ci-dessous) |

**Coefficient et point de RDV.** Prise en charge = point de RDV convenu (`conversations/{bookingId}.agreedMeetingPoint`) s'il existe, sinon domicile. `bookingService.requestSeat` lit la conversation dans sa transaction (point déjà convenu → base `MEETING_POINT`) ; `chatService.acceptMeetingPoint` (passager **ou** conducteur) recalcule `coefficient` / `coefficientBasis` dans la même transaction si le booking est PENDING/CONFIRMED et le trajet OPEN. Après la clôture, le coefficient n'évolue plus. Anti-fraude : les rules recalculent le coefficient depuis le point de référence (domicile du demandeur ou point convenu) par une **approximation équirectangulaire** (cos de la latitude moyenne par série de Taylor, pas de trigonométrie dans les rules) et exigent un écart **≤ ± 0,03** avec la valeur écrite (miroir client testé : `approxCoefficientFromPickup`, `COEFFICIENT_RULES_TOLERANCE`).

## `payments/{bookingId}` — suivi des sommes (`Payment`)

| Champ | Type | Notes |
|---|---|---|
| `rideId`, `bookingId`, `driverId`, `passengerId` | string | |
| `driverName`, `passengerName`, `rideLabel` | string | `rideLabel` ex. « Annemasse → MJS » |
| `rideDate` | Timestamp | = `ride.departureAt` |
| `amountCents` | int | **doit égaler** `ride.finalShares[bookingId]` **et** la part métier `calculatedTripCostCents × booking.coefficient ÷ ride.seatsTaken` à **± 1 pas d'arrondi** près (1 / 5 / 10 / 50 c selon `snapshot.rounding`) — vérifié par les rules |
| `status` | `PENDING` → `RECEIVED` \| `CANCELLED` | |
| `createdAt`, `receivedAt`, `cancelledAt` | Timestamp \| null | |

Créé uniquement dans la transaction de clôture (booking CONFIRMED, trajet passant de OPEN à COMPLETED). Seul le conducteur change le statut (validation unitaire ou groupée en batch). Aucun paiement réel n'est effectué par l'application. Détail du contrôle des montants : [SECURITE_FIRESTORE.md §3.3](./SECURITE_FIRESTORE.md#33-paiements--contrôle-des-montants-à-la-clôture).

## `conversations/{rideId}_{passengerId}` — messagerie trajet (`Conversation`)

Une conversation par couple (trajet, passager), id déterministe identique à celui du booking. Strictement privée : lue et écrite **uniquement par les 2 participants** (compte actif) ; **aucun accès ADMIN**, y compris en lecture.

| Champ | Type | Notes |
|---|---|---|
| `rideId`, `driverId`, `passengerId` | string | `driverId` = conducteur du trajet (vérifié) ; `id == rideId + '_' + passengerId` |
| `participantIds` | `[driverId, passengerId]` | sert aux requêtes `array-contains uid` et aux rules |
| `driverName`, `passengerName`, `rideLabel` | string | dénormalisés (« Prénom N. », « Annemasse → MJS ») |
| `rideDepartureAt` | Timestamp | = `ride.departureAt` |
| `lastMessageText`, `lastSenderId`, `lastMessageAt` | string ≤ 120 \| null, string \| null, Timestamp | aperçu de la boîte de réception ; à la création `lastMessageAt = createdAt` et le reste `null` (conversation vide visible, jamais « non lue ») |
| `lastMessageId` | string \| null | *technique* : id du dernier message, couple message ↔ aperçu dans le même batch |
| `lastReadAt` | map `uid → Timestamp \| null` | chaque participant n'écrit que sa clé, à l'heure serveur |
| `pendingMeetingPoint` | `{ messageId, proposedBy }` \| null | proposition de point de RDV **en attente** (dernière carte `MEETING_POINT` envoyée, remplace la précédente) |
| `agreedMeetingPoint` | `{ label, location, at, messageId, proposedBy, acceptedBy, agreedAt }` \| null | point de RDV **convenu** : copie figée de la carte acceptée par l'autre participant ; reste en place jusqu'à une nouvelle acceptation ; base du coefficient `MEETING_POINT` |
| `createdAt` | Timestamp | serveur |

Anciens documents sans `pendingMeetingPoint` / `agreedMeetingPoint` : lus `null`. Création : passager sur un trajet OPEN qui n'est pas le sien, ou conducteur avec un passager ayant un booking (tout statut). Jamais supprimée.

### `conversations/{id}/messages/{messageId}` (`ChatMessage`)

| Champ | Type | Notes |
|---|---|---|
| `senderId` | string | = auteur (vérifié) |
| `kind` | `TEXT` \| `MEETING_POINT` \| `MEETING_POINT_ACCEPTED` | |
| `text` | string | TEXT : 1–1000 car. ; MEETING_POINT : note 0–300 ; ACCEPTED : vide |
| `meetingPoint` | `{ label ≤ 200, location { lat, lng }, at: Timestamp \| null }` \| null | coordonnées **non arrondies** (visibles des 2 participants seulement) ; ACCEPTED : copie du lieu accepté |
| `refMessageId` | string \| null | contre-proposition : carte MEETING_POINT d'origine (facultatif) ; ACCEPTED : carte acceptée (obligatoire) |
| `createdAt` | Timestamp | serveur |

Messages **immuables** (ni modification ni suppression). Chaque envoi est un batch message + mise à jour de la conversation (aperçu, `lastReadAt[moi]`, et selon le cas `pendingMeetingPoint` / `agreedMeetingPoint`), plus la mise à jour du coefficient du booking lors d'une acceptation.

## `appSettings/global` — paramètres (`AppSettings`)

`mjsAddress` (initiale : Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates — lat 46.16647, lng 6.10758), `fuelPricePerLiterCents` (initial 200 = 2.00 CHF/L), `weeksPerYear` (52), `daysPerWeek` (5), `vacationWeeks` (6), `extraDaysOff` (2), `workingDaysMode` (`COMPUTED` | `MANUAL`), `workingDaysManual` (228), `rounding` (`CENT` | `FIVE_CENTS` | `TEN_CENTS` | `FIFTY_CENTS` ; initial `FIVE_CENTS` = 0.05 CHF, usage suisse), `includeParking`, `includeToll`, `maxAnnualParkingCostCents` (int ≥ 0 \| null ; initial 240000 = 2’400 CHF/an ; null ou champ absent = aucun plafond), `updatedAt`, `updatedBy`.

`maxAnnualParkingCostCents` est un **plafond anti-fraude** : le coût annuel de parking déclaré par un conducteur (conservé tel quel dans `users/{uid}.vehicle`) est ramené à ce plafond dans le snapshot des **nouveaux** trajets ; les trajets déjà publiés gardent leur snapshot. Vérifié par les rules à la publication (voir SECURITE_FIRESTORE §3.1). Un document antérieur sans ce champ est lu comme « aucun plafond » ; pour l'ajouter sur un projet existant : `node scripts/seed-settings.mjs --project <id> --set-max-parking 2400`.

Valeurs initiales écrites **uniquement** par `scripts/seed-settings.mjs` ; ensuite modifiables dans *Administration → Paramètres* (bornes vérifiées par les rules). Une modification n'affecte que les trajets publiés ensuite (snapshot).

## `auditLogs/{id}` — journal (`AuditLog`)

`action` (`BOOKING_ACCEPTED`, `BOOKING_REJECTED`, `RIDE_CANCELLED`, `RIDE_COMPLETED`, `PAYMENT_RECEIVED`, `PAYMENT_CANCELLED`, `SETTINGS_UPDATED`, `USER_UPDATED`), `actorId` (= auteur, vérifié), `targetId`, `details` (≤ 20 clés), `createdAt`. Écrit dans la même transaction/batch que l'action (`src/services/audit.ts`). Append-only, lu par l'ADMIN.

---

## Index composites (`firestore.indexes.json`, 18 index)

| Collection | Champs | Requête servie |
|---|---|---|
| `rides` | `status` ↑, `departureAt` ↑ | recherche de trajets OPEN sur une période ; compteur admin des trajets ouverts |
| `rides` | `status` ↑, `departureAt` ↓ | admin : trajets par statut, plus récents d'abord |
| `rides` | `driverId` ↑, `departureAt` ↑ | mes trajets à venir (conducteur) |
| `rides` | `driverId` ↑, `departureAt` ↓ | historique conducteur |
| `bookings` | `passengerId` ↑, `rideDepartureAt` ↑ | mes réservations à venir ; réservations dans la fenêtre de recherche |
| `bookings` | `passengerId` ↑, `rideDepartureAt` ↓ | historique passager |
| `bookings` | `rideId` ↑, `driverId` ↑ | demandes d'un trajet (conducteur, annulation, clôture) |
| `bookings` | `driverId` ↑, `status` ↑ | compteur des demandes en attente (`count()`) |
| `payments` | `driverId` ↑, `createdAt` ↓ | paiements à recevoir (paginé) |
| `payments` | `passengerId` ↑, `createdAt` ↓ | paiements dus (paginé) |
| `payments` | `driverId` ↑, `status` ↑ | totaux conducteur (`sum(amountCents)`) |
| `payments` | `passengerId` ↑, `status` ↑ | totaux passager |
| `payments` | `driverId` ↑, `status` ↑, `amountCents` ↑ | agrégat `sum(amountCents)` conducteur (un `sum()` exige le champ sommé dans l'index) |
| `payments` | `passengerId` ↑, `status` ↑, `amountCents` ↑ | agrégat `sum(amountCents)` passager (accueil « À régler », Paiements) |
| `rides` | `status` ↑, `passengerKm` ↑, `seatsTaken` ↑, `seatsTotal` ↑ | dashboard admin : taux de remplissage et CO₂ (`sum()` sur les trajets COMPLETED) |
| `users` | `active` ↑, `vehicle.consumptionLPer100` ↑ | dashboard : conducteurs actifs (`count()`) |
| `users` | `active` ↑, `approvedAt` ↑, `createdAt` ↑ | admin : comptes en attente de validation (`active == false && approvedAt == null`, plus anciens d'abord, max 50) |
| `conversations` | `participantIds` CONTAINS, `lastMessageAt` ↓ | boîte de réception (`watchMyConversations`, 30 max) |

Les tris sur un seul champ (`users.createdAt`, `auditLogs.createdAt`, `bookings.status`) utilisent les index automatiques.

## Pagination et coût

Listes paginées par 20 (`PAGE_SIZE`, curseur `startAfter`) ; recherche limitée à 100 trajets ; totaux et statistiques par agrégations serveur (`count()`, `sum()`) au lieu de lectures massives ; cache persistant IndexedDB côté client. Voir l'estimation des quotas dans [FIREBASE.md](./FIREBASE.md#3-quotas-spark-vs-usage-estimé-200-utilisateurs).

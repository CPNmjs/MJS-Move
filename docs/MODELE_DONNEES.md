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

« Utilisateur actif » = authentifié **et** `users/{uid}.active == true`, c'est-à-dire **validé par un ADMIN**. Un compte en attente ne lit que son propre `users/{uid}`.

Cycle de vie d'un compte : inscription → `active = false` (en attente) → validation ADMIN → `active = true` → désactivation éventuelle (`false`). Le premier ADMIN est bootstrapé par `scripts/promote-admin.mjs` (`role = ADMIN`, `active = true`). Voir [SECURITE_FIRESTORE.md §5](./SECURITE_FIRESTORE.md#5-validation-des-inscriptions-par-un-admin).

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
| `vehicle` | `VehicleProfile` | `{ label, consumptionLPer100, maxPassengers (0–8), annualParkingCostCents }`, champs nullables |
| `lastTollCents` | number \| null | dernier péage saisi (pré-remplissage) |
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
| `snapshot` | `RideSnapshot` | paramètres figés à la publication (§18) : `fuelPriceUsedCents, workingDaysUsed, annualParkingCostUsedCents, consumptionUsed, roadDistanceKm, tollUsedCents, fuelCostCents, parkingDailyCostCents, calculatedTripCostCents, rounding, distanceSource, parkingCapApplied`. Invariant vérifié par les rules : `calculatedTripCostCents = fuelCostCents + parkingDailyCostCents + tollUsedCents`. `annualParkingCostUsedCents` = coût annuel retenu **après** plafonnement (`min(parking déclaré, appSettings.maxAnnualParkingCostCents)`) ; `parkingCapApplied` (bool) = le plafond a réduit un parking inclus dans le coût — absent sur les snapshots antérieurs (lu `false`) |
| `status` | `OPEN` → `COMPLETED` \| `CANCELLED` | |
| `recurrenceGroupId` | string \| null | commun aux occurrences d'un trajet récurrent (max 60 par publication) |
| `finalShares` | map `bookingId → cents` \| null | figé à la clôture, une entrée par passager confirmé |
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
| `coefficient` | number [0, 1] | coefficient de distance §20 |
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

## `payments/{bookingId}` — suivi des sommes (`Payment`)

| Champ | Type | Notes |
|---|---|---|
| `rideId`, `bookingId`, `driverId`, `passengerId` | string | |
| `driverName`, `passengerName`, `rideLabel` | string | `rideLabel` ex. « Annemasse → MJS » |
| `rideDate` | Timestamp | = `ride.departureAt` |
| `amountCents` | number | **doit égaler** `ride.finalShares[bookingId]` (rules) |
| `status` | `PENDING` → `RECEIVED` \| `CANCELLED` | |
| `createdAt`, `receivedAt`, `cancelledAt` | Timestamp \| null | |

Créé uniquement dans la transaction de clôture (booking CONFIRMED, trajet passant de OPEN à COMPLETED). Seul le conducteur change le statut (validation unitaire ou groupée en batch). Aucun paiement réel n'est effectué par l'application.

## `appSettings/global` — paramètres (`AppSettings`)

`mjsAddress` (initiale : Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates — lat 46.16647, lng 6.10758), `fuelPricePerLiterCents` (initial 200 = 2.00 CHF/L), `weeksPerYear` (52), `daysPerWeek` (5), `vacationWeeks` (6), `extraDaysOff` (2), `workingDaysMode` (`COMPUTED` | `MANUAL`), `workingDaysManual` (228), `rounding` (`CENT` | `FIVE_CENTS` | `TEN_CENTS` | `FIFTY_CENTS` ; initial `FIVE_CENTS` = 0.05 CHF, usage suisse), `includeParking`, `includeToll`, `maxAnnualParkingCostCents` (int ≥ 0 \| null ; initial 240000 = 2’400 CHF/an ; null ou champ absent = aucun plafond), `updatedAt`, `updatedBy`.

`maxAnnualParkingCostCents` est un **plafond anti-fraude** : le coût annuel de parking déclaré par un conducteur (conservé tel quel dans `users/{uid}.vehicle`) est ramené à ce plafond dans le snapshot des **nouveaux** trajets ; les trajets déjà publiés gardent leur snapshot. Vérifié par les rules à la publication (voir SECURITE_FIRESTORE §3.1). Un document antérieur sans ce champ est lu comme « aucun plafond » ; pour l'ajouter sur un projet existant : `node scripts/seed-settings.mjs --project <id> --set-max-parking 2400`.

Valeurs initiales écrites **uniquement** par `scripts/seed-settings.mjs` ; ensuite modifiables dans *Administration → Paramètres* (bornes vérifiées par les rules). Une modification n'affecte que les trajets publiés ensuite (snapshot).

## `auditLogs/{id}` — journal (`AuditLog`)

`action` (`BOOKING_ACCEPTED`, `BOOKING_REJECTED`, `RIDE_CANCELLED`, `RIDE_COMPLETED`, `PAYMENT_RECEIVED`, `PAYMENT_CANCELLED`, `SETTINGS_UPDATED`, `USER_UPDATED`), `actorId` (= auteur, vérifié), `targetId`, `details` (≤ 20 clés), `createdAt`. Écrit dans la même transaction/batch que l'action (`src/services/audit.ts`). Append-only, lu par l'ADMIN.

---

## Index composites (`firestore.indexes.json`, 14 index)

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
| `users` | `active` ↑, `vehicle.consumptionLPer100` ↑ | dashboard : conducteurs actifs (`count()`) |
| `users` | `active` ↑, `createdAt` ↑ | admin : comptes en attente de validation (`listPendingUsers`, plus anciens d'abord, max 50) |

Les tris sur un seul champ (`users.createdAt`, `auditLogs.createdAt`, `bookings.status`) utilisent les index automatiques.

## Pagination et coût

Listes paginées par 20 (`PAGE_SIZE`, curseur `startAfter`) ; recherche limitée à 100 trajets ; totaux et statistiques par agrégations serveur (`count()`, `sum()`) au lieu de lectures massives ; cache persistant IndexedDB côté client. Voir l'estimation des quotas dans [FIREBASE.md](./FIREBASE.md#3-quotas-spark-vs-usage-estimé-200-utilisateurs).

# Sécurité Firestore

Sans Cloud Functions (plan Spark), **les Security Rules sont le seul garde-fou côté serveur** : le client (navigateur) est considéré comme non fiable, toute écriture est revalidée par `firestore.rules`. Principe : **tout ce qui n'est pas explicitement autorisé est refusé**, et aucune suppression n'est possible côté client.

## 1. Fonctions de base

| Fonction | Signification |
|---|---|
| `signedIn()` | requête authentifiée |
| `isActive()` | authentifié **et** `users/{uid}` existe **et** `active == true` |
| `isAdmin()` | `isActive()` **et** `role == 'ADMIN'` |
| `changedKeys()` | champs modifiés par l'update (liste blanche par cas) |
| `validAddress`, `validVehicle`, `validSnapshot`, `validSettings`… | schéma : clés autorisées / obligatoires, types, bornes, longueurs |
| `isRounded3(v)` | coordonnée arrondie à 3 décimales (départs des trajets) |

Un compte non actif (`active=false` : **en attente de validation** après inscription, ou désactivé par un ADMIN) n'a accès à **aucune** donnée partagée, même avec une session Auth valide ; il ne peut lire que son propre document `users/{uid}` (pour afficher l'écran d'attente). Voir §5.

## 2. Matrice des droits

Légende : ✅ autorisé · ⚠️ autorisé sous conditions · ❌ refusé. « Actif » = utilisateur connecté et actif.

| Collection | Lire | Lister | Créer | Modifier | Supprimer |
|---|---|---|---|---|---|
| `users/{uid}` | propriétaire, ADMIN | ADMIN | ⚠️ soi-même uniquement, `role=USER`, **`active=false`**, **`approvedAt=null`** (en attente de validation), e-mail = jeton | ⚠️ propriétaire : `firstName, lastName, phone, homeAddress, vehicle, lastTollCents, homeAddressUpdatedAt` (changement de domicile horodaté `== request.time`, domicile non effaçable) ; ADMIN : `role, active, approvedAt` uniquement (`approvedAt` posé une seule fois, à l'activation, `== request.time`) | ❌ |
| `publicProfiles/{uid}` | actif (document par document) | ADMIN | ⚠️ soi-même, **`active=false`** | ⚠️ propriétaire : nom, initiales, commune, véhicule ; ADMIN : `active` | ❌ |
| `rides/{id}` | actif | actif | ⚠️ actif, `driverId = soi`, statut OPEN, compteurs à 0, départ arrondi, snapshot cohérent, 1–8 places | ⚠️ voir §3.1 | ❌ |
| `bookings/{rideId}_{uid}` | passager, conducteur, ADMIN | ⚠️ requête filtrée sur `passengerId == uid` ou `driverId == uid` (ADMIN : libre) | ⚠️ passager, id déterministe, trajet OPEN, futur, non complet, pas son propre trajet, compteur du trajet incrémenté, coefficient recalculé (±0,03) | ⚠️ voir §3.2 | ❌ |
| `payments/{bookingId}` | conducteur, passager concernés, ADMIN | idem (requête filtrée) | ⚠️ conducteur, dans la transaction de clôture, montant = part figée = part métier (± 1 pas d'arrondi, §3.3) | ⚠️ conducteur : PENDING → RECEIVED / CANCELLED | ❌ |
| `conversations/{rideId}_{passengerId}` | ⚠️ les 2 participants (**pas d'ADMIN**) | ⚠️ requête `participantIds array-contains uid` | ⚠️ passager (trajet OPEN, pas le sien) ou conducteur (passager avec booking) | ⚠️ participants : aperçu, sa clé `lastReadAt`, point de RDV (§3.5) | ❌ |
| `conversations/{id}/messages/{mid}` | ⚠️ les 2 participants | ⚠️ les 2 participants | ⚠️ expéditeur = soi, couplé à la conversation dans le même batch | ❌ (immuables) | ❌ |
| `appSettings/global` | actif | actif | ⚠️ ADMIN, schéma et bornes valides | ⚠️ ADMIN, `updatedBy = soi`, `updatedAt = request.time` | ❌ |
| `auditLogs/{id}` | ADMIN | ADMIN | ⚠️ actif, `actorId = soi`, action connue | ❌ | ❌ |

Correspondance avec la spec §44 :

| Exigence | Règle |
|---|---|
| Un utilisateur modifie son propre profil | `users` / `publicProfiles` : `uid() == userId`, liste blanche de champs ; rôle, statut et e-mail non modifiables |
| Un passager crée ses propres demandes | `validBookingRequest` : `passengerId == uid()` et `bookingId == rideId + '_' + uid()` |
| Un conducteur gère uniquement ses propres trajets | `driverRideUpdate` : `resource.data.driverId == uid()` |
| Un conducteur accepte/refuse uniquement ses réservations | `driverDecision` sous `resource.data.driverId == uid()` |
| Un conducteur modifie uniquement ses paiements à recevoir | `payments` update : `driverId == uid()` et `status == 'PENDING'` |
| Un passager lit ses paiements sans les valider | lecture si `passengerId == uid()` ; aucune règle d'update pour le passager |
| Seul un ADMIN modifie les paramètres globaux | `appSettings` : `isAdmin()` ; `maxAnnualParkingCostCents` = entier ≥ 0 ou `null` |
| Un conducteur ne gonfle pas les parts via un parking fictif | `rides` create : `parkingWithinCap(snapshot)` (§3.1) |
| Un conducteur ne gonfle pas les montants dus à la clôture | `payments` create : `expectedShareMatches` ; `rides` clôture : `sharesBounded` (§3.3) |
| Un coefficient de distance ne peut pas être inventé | `bookings` : `coefficientMatches` depuis le domicile ou le point de RDV convenu (§3.2) |
| La messagerie reste privée entre les 2 participants | `conversations` / `messages` : `uid() in participantIds`, aucune clause ADMIN (§3.5) |
| Les données privées ne sont jamais publiques | `users` lisible par le propriétaire / ADMIN seulement, pas de listing ; aucune collection lisible sans authentification |

## 3. Invariants métier garantis par les rules

### 3.1 Trajets
- **Création** : toutes les clés présentes et seulement elles ; `seatsTaken == 0`, `pendingCount == 0`, `status == 'OPEN'`, `finalShares == null`, `createdAt == request.time` ; `snapshot.calculatedTripCostCents == fuelCostCents + parkingDailyCostCents + tollUsedCents`.
- **Plafond anti-fraude du parking** (création) : si `appSettings/global.maxAnnualParkingCostCents` est un nombre (`cap`), le snapshot doit respecter `annualParkingCostUsedCents <= cap` **et** `parkingDailyCostCents <= ⌈cap ÷ jours⌉` (arrondi au centime supérieur = tolérance d'arrondi ≤ 1 centime), avec *jours* = `snapshot.workingDaysUsed` **et** les jours travaillés recalculés depuis les paramètres courants (empêche de contourner le plafond avec un `workingDaysUsed` artificiellement bas) ; `workingDaysUsed <= 0` impose une part journalière nulle. `annualParkingCostUsedCents >= 0` dans tous les cas ; `parkingCapApplied`, facultatif, doit être un booléen. Un conducteur qui déclare un parking énorme dans son profil (champ conservé) ne peut donc pas gonfler les parts, même avec un client modifié. Sans plafond (`null` ou champ absent) : aucune contrainte supplémentaire. Limite connue : si un ADMIN modifie le plafond ou les jours travaillés pendant qu'un conducteur publie, la publication peut être refusée une fois (il suffit de réessayer).
- **Péage** (conducteur, OPEN) : dans le snapshot, seuls `tollUsedCents` et `calculatedTripCostCents` peuvent changer (et `parkingCapApplied` être matérialisé à `false` sur un snapshot ancien), l'invariant reste vrai. Les champs parking ne pouvant pas changer, le plafond **en vigueur** n'est pas re-vérifié : un trajet publié garde son snapshot même si le plafond est abaissé ensuite.
- **Compteurs** : `0 <= seatsTaken <= seatsTotal`, `pendingCount >= 0`. Un passager ne peut toucher aux compteurs que de ±1 et **en cohérence avec sa propre réservation modifiée dans la même transaction** (`getAfter`).
- **Annulation** (conducteur ou ADMIN) : OPEN → CANCELLED, `cancelledAt == request.time`, `pendingCount = 0`.
- **Clôture** (conducteur) : OPEN → COMPLETED, `finalShares` contient exactement `seatsTaken` entrées, chacune entière, ≥ 0 et ≤ `calculatedTripCostCents ÷ seatsTaken` + 1 pas d'arrondi (`sharesBounded`, coefficient ≤ 1), `pendingCount = 0`, `passengerKm >= 0`. Le montant exact de chaque part est contrôlé par le paiement correspondant (§3.3).

### 3.2 Réservations — anti-doublon et dernière place
- ID imposé `{rideId}_{uid}` → **pas de double demande** ; une nouvelle demande n'est possible que depuis REJECTED/CANCELLED.
- Acceptation : `rideAfter.seatsTaken == rideBefore.seatsTaken + 1` **et** `<= seatsTotal`. Deux acceptations concurrentes de la dernière place : la transaction client relit le trajet ; la seconde échoue (`RIDE_FULL`), et même un client modifié ne peut pas dépasser `seatsTotal`.
- Le passager ne peut jamais passer sa demande en CONFIRMED.
- Les compteurs du trajet et le statut de la réservation doivent évoluer **ensemble** (vérifié par `get`/`getAfter`), sinon refus.
- **Coefficient de distance (anti-fraude)** : à la demande, `coefficient` doit correspondre, à **± 0,03** près, au coefficient recalculé par les rules depuis le point de prise en charge : `coefficientBasis` absent ou `HOME` → `users/{uid}.homeAddress` du demandeur ; `MEETING_POINT` → `agreedMeetingPoint` de `conversations/{bookingId}` (doit exister). Les rules n'ont pas de trigonométrie : distance **équirectangulaire** (`Δlng × cos(latitude moyenne)`, cos par série de Taylor d'ordre 6, erreur < 1e-4 vers 46° N), ratio des racines des carrés (le rayon terrestre s'annule) ; départ = destination → coefficient ≤ 0,03 ; prise en charge plus loin que le départ → ≥ 0,97. Le client calcule en haversine (`coefficientFromPickup`) ; miroir testé de l'approximation des rules : `approxCoefficientFromPickup`.
- **Recalcul au point de RDV** : update limité à `coefficient` + `coefficientBasis` (= `MEETING_POINT`), par le passager **ou** le conducteur du booking, booking PENDING/CONFIRMED, trajet OPEN, et seulement si l'accord est posé **dans le même batch** par l'auteur (`getAfter(conversation).agreedMeetingPoint` : `acceptedBy == uid()`, `agreedAt == request.time`) ; coefficient vérifié ±0,03 contre ce point. Les anciens clients (sans `coefficientBasis`) restent acceptés (base HOME).

### 3.3 Paiements — contrôle des montants à la clôture
- Création uniquement par le conducteur, pour une réservation **CONFIRMED** (`get(bookings/{bookingId})`) de **son** trajet (même `rideId`, `driverId`, `passengerId`), quand le trajet passe de OPEN à COMPLETED dans la même transaction (`getAfter(rides/{rideId})`), avec `amountCents` **entier** et `amountCents == finalShares[bookingId]`.
- **Part métier vérifiée** (`expectedShareMatches`) : part attendue = `snapshot.calculatedTripCostCents × booking.coefficient ÷ ride.seatsTaken` ; exigence `|amountCents − part attendue| ≤ 1 pas d'arrondi` (1 c `CENT`, 5 c `FIVE_CENTS`, 10 c `TEN_CENTS`, 50 c `FIFTY_CENTS`, `roundingStep(snapshot.rounding)`). `seatsTaken` est le nombre de passagers CONFIRMED : il n'évolue qu'avec les transitions de réservations vérifiées par les rules (§3.2), ne peut pas changer pendant la clôture, et `finalShares` doit compter exactement `seatsTaken` entrées (le service vérifie aussi `confirmés == seatsTaken` dans sa transaction).
- **Pourquoi une tolérance** : les rules n'implémentent pas l'arrondi exact de `applyMoneyRounding` (au plus proche, demi vers le haut, flottants). L'arrondi au plus proche s'écarte au plus d'un demi-pas de la valeur exacte ; une tolérance d'un pas couvre ce cas et les erreurs de virgule flottante, tout en interdisant tout gonflement significatif (au pire +1 pas par passager, soit au plus 0,50 CHF en `FIFTY_CENTS`).
- **Limites** : la somme des parts n'est pas vérifiable (pas de boucle sur une map dans les rules) → contrôle **par paiement** + borne de chaque valeur de `finalShares` (§3.1). Un conducteur qui omettrait de créer les paiements ne pourrait plus le faire ensuite (création réservée à la transition OPEN → COMPLETED) ; aucun montant ne serait dû. Le coefficient lui-même reste soumis à la tolérance ±0,03 de §3.2. Clôture sans passager : `finalShares` vide, rien à vérifier.
- Seules transitions : PENDING → RECEIVED (`receivedAt`) et PENDING → CANCELLED (`cancelledAt`), par le conducteur, sans toucher au montant.

### 3.4 Journal d'audit
Append-only : `actorId == uid()`, horodatage serveur, aucune modification ni suppression. Les scripts d'administration (firebase-admin) écrivent avec `actorId` = `admin-script` / `seed-script` (le SDK Admin contourne les rules).

### 3.5 Messagerie et point de rendez-vous
- **Confidentialité** : `conversations/{rideId}_{passengerId}` et ses `messages` ne sont lisibles que par les 2 participants actifs (`uid() in participantIds`) ; **aucun accès ADMIN** (ni lecture ni écriture). Les listes doivent filtrer `participantIds array-contains uid`. Lecture d'un id inexistant (ouverture idempotente) limitée à ses propres ids (passager) ou aux trajets dont on est le conducteur → pas de sondage d'existence.
- **Création** : `participantIds == [driverId, passengerId]`, conducteur = conducteur du trajet, aperçu vide, `lastMessageAt == createdAt == request.time`, `pendingMeetingPoint` / `agreedMeetingPoint` nuls ; passager sur un trajet OPEN qui n'est pas le sien, ou conducteur avec un passager ayant une réservation.
- **Messages immuables**, `senderId == uid()`, horodatage serveur ; chaque message est **couplé** à la mise à jour de la conversation dans le même batch (`lastMessageId`, `lastSenderId`, `lastMessageAt`) ; un participant n'écrit que sa propre clé `lastReadAt`.
- **Proposition** (`MEETING_POINT`) : la carte devient `pendingMeetingPoint = { messageId, proposedBy: moi }` dans le même batch (remplace la précédente) ; `refMessageId` facultatif = carte MEETING_POINT existante de la conversation.
- **Acceptation** : uniquement la proposition **en attente** de **l'autre** participant ; `agreedMeetingPoint` = copie identique de la carte (`label`, `location`, `at`), `acceptedBy == uid()`, `agreedAt == request.time`, `pendingMeetingPoint` remis à `null`, message `MEETING_POINT_ACCEPTED` de l'accepteur référant la carte. Le booking peut être mis à jour dans le même batch (coefficient, §3.2).
- Les coordonnées du point de RDV ne sont pas arrondies : elles ne sont visibles que des 2 participants.

## 4. Données personnelles (§45)

| Donnée | Emplacement | Qui peut la lire |
|---|---|---|
| Adresse du domicile (libellé, code postal) | `users/{uid}.homeAddress` | propriétaire, ADMIN |
| Latitude / longitude du domicile | `users/{uid}.homeAddress.location` | propriétaire, ADMIN |
| Téléphone | `users/{uid}.phone` | propriétaire, ADMIN |
| E-mail | `users/{uid}.email` (+ Firebase Auth) | propriétaire, ADMIN |
| Commune | `publicProfiles.city`, `rides.departure.city`, `bookings.passengerCity` | utilisateurs actifs / parties concernées |
| Point de départ d'un trajet | `rides.departure.location` **arrondi à ~100 m** ; libellé réduit à la commune si départ du domicile | utilisateurs actifs |
| Distance domicile passager → départ | `bookings.distanceToDepartureKm` | passager, conducteur concernés |

Mesures :
- **Pas de dump possible** : `users` n'est pas listable sauf par un ADMIN ; `publicProfiles` n'est lisible que document par document ; aucune lecture anonyme.
- Le tri par proximité est calculé **côté client** à partir du domicile de l'utilisateur courant uniquement (lu dans son propre document).
- Les distances passager ↔ départ sont des valeurs agrégées (km), pas des coordonnées.
- Aucune donnée personnelle dans les logs d'audit au-delà des identifiants et montants.
- Pas de copie de données de prod vers dev.
- Comptes ADMIN : limiter au strict nécessaire (RH / responsable mobilité) ; ils voient toutes les adresses.

## 5. Validation des inscriptions par un ADMIN

Décision produit : l'inscription (e-mail / mot de passe) reste ouverte côté Firebase Auth, mais **aucun nouveau compte n'accède aux données avant validation par un ADMIN**. Une personne extérieure connaissant l'URL ne voit donc ni trajets, ni profils, ni communes.

```mermaid
stateDiagram-v2
  [*] --> EnAttente : inscription (users + publicProfiles, active=false)
  EnAttente --> Actif : ADMIN valide (Administration › Comptes en attente)
  EnAttente --> [*] : ADMIN refuse / ignore (compte jamais activé)
  Actif --> Désactivé : ADMIN désactive
  Désactivé --> Actif : ADMIN réactive
```

| Étape | Comportement |
|---|---|
| Inscription | `users/{uid}` et `publicProfiles/{uid}` créés en batch avec `role = 'USER'` et **`active = false`** (imposé par les rules : un client ne peut ni se créer actif, ni se créer ADMIN). |
| En attente | L'utilisateur connecté voit un **écran d'attente** (« compte en cours de validation ») ; il ne peut lire que son propre `users/{uid}`. `isActive()` étant faux, toutes les autres collections lui sont refusées. |
| Validation | Un ADMIN ouvre *Administration › Comptes en attente* et active le compte (`users.active` + `publicProfiles.active` = `true`, écrits en batch avec une entrée `auditLogs` `USER_UPDATED`). La session de l'utilisateur se débloque automatiquement (écoute `onSnapshot` de son document). |
| Premier ADMIN | Personne ne peut valider le tout premier compte : il est **bootstrapé** par `node scripts/promote-admin.mjs --project <id> --email <email>`, qui exécute avec le SDK Admin (hors rules) `role = 'ADMIN'` **et** `active = true`. |
| Désactivation | Un ADMIN repasse `active = false` : accès coupé immédiatement, déconnexion côté app. Un ADMIN ne peut pas se désactiver lui-même. |

Contrôle complémentaire recommandé : l'ADMIN vérifie que l'e-mail est bien une adresse professionnelle MJS avant de valider.

Implémentation : `firestore.rules` impose `active == false` et `approvedAt == null` à la création de `users` (et `active == false` pour `publicProfiles`) ; seul un ADMIN pose `approvedAt`, une seule fois, à l'activation (`adminFirstApproval`), ce qui distingue « en attente » (`approvedAt == null`) de « désactivé » ; `authService.onSession` émet le compte inactif tel quel (l'UI affiche l'écran d'attente) ; `adminService.listPendingUsers()` (index `active` + `approvedAt` + `createdAt`, 50 max) et `countPendingUsers()` (agrégat `count()`) alimentent la section admin ; `scripts/promote-admin.mjs` active `users` **et** `publicProfiles` du premier ADMIN.

## 5 bis. Autres points d'attention

| Sujet | État | Recommandation |
|---|---|---|
| Vérification de l'e-mail | non exigée (la validation ADMIN la remplace) | Optionnel : afficher l'état `emailVerified` à l'ADMIN dans *Comptes en attente*. |
| App Check | non activé | Optionnel, voir [FIREBASE.md](./FIREBASE.md#26-app-check-optionnel). |
| Coût des rules | chaque requête déclenche `get(users/{uid})` (et `get`/`getAfter` pour les transitions) | Ces lectures sont facturées (1 par document distinct par requête) ; incluses dans l'estimation des quotas. |
| ADMIN : lecture de tous les `users` | nécessaire à l'administration | Limiter le nombre d'ADMIN ; journal d'audit des changements de rôle. |

## 6. Tests des règles

- Emplacement : `tests/rules/*.test.ts`, configuration `vitest.rules.config.ts`, utilitaires `tests/rules/helpers.ts` (`@firebase/rules-unit-testing`).
- Commande : `npm run test:rules` → `firebase emulators:exec --only firestore,auth --project demo-mjs-move "vitest run --config vitest.rules.config.ts"` (émulateurs **Firestore et Auth**). **Java requis** (JDK 21 recommandé). Exécutée à chaque push/PR par la CI (`.github/workflows/ci.yml`, job *rules*), test d'intégration compris.
- Couverture actuelle :
  - `users-settings-audit.test.ts` : inscription (batch users + publicProfiles), refus d'auto-attribution ADMIN / inactif / autre uid, confidentialité des données privées et absence de listing, rôle et statut non modifiables par l'utilisateur, pouvoirs limités de l'ADMIN, profils publics, `appSettings` (lecture active, écriture ADMIN), `auditLogs` append-only.
  - `rides-bookings.test.ts` : création valide / invalide (y compris batch d'occurrences), péage, champs non modifiables, annulation (conducteur, modération ADMIN), demande de place (id déterministe, compteur, transaction), **doublons**, nouvelle demande après refus, trajet complet / non ouvert, confidentialité des réservations, acceptation / refus, **anti-surbooking**, auto-confirmation impossible, annulations passager, clôture des réservations à l'annulation.
  - `payments.test.ts` : clôture (parts figées + paiements + demandes closes), montant ≠ part figée, parts incomplètes, passager ne peut ni créer ni clôturer, paiement hors clôture, lecture restreinte, transitions RECEIVED / CANCELLED réservées au conducteur, validation groupée, suppression interdite.
  - `parking-cap.test.ts` : plafond du parking — publication au-dessus du plafond refusée (annuel ou part journalière gonflée, `workingDaysUsed` artificiellement bas), au plafond acceptée, plafond 0, sans plafond (null / champ absent) acceptée, batch d'occurrences, péage d'un trajet ancien après abaissement du plafond, champs parking non modifiables, plafond modifiable par un ADMIN seulement, type (entier ≥ 0 ou null).
  - `booking-coefficient.test.ts` : coefficient vérifié (±0,03) depuis le domicile ou le point de RDV convenu, recalcul à l'acceptation d'un point (passager / conducteur, trajet OPEN, même batch).
  - `chat.test.ts` : confidentialité des conversations (participants seulement, pas d'ADMIN), création, messages immuables couplés à l'aperçu, `lastReadAt`, proposition / contre-proposition / acceptation du point de RDV.
  - `closing-amounts.test.ts` : montants de clôture — part correcte acceptée (`CENT`, `FIVE_CENTS`, 8 passagers), montant gonflé ou sous-évalué au-delà d'un pas refusé, parts `finalShares` gonflées sans paiement refusées, montant non entier, réservation non CONFIRMED, trajet d'un autre conducteur, clôture sans passager.
  - `chat.integration.test.ts`, `closing.integration.test.ts` : vrais `chatService` / `rideService.completeRide` (coefficient 0,5 + arrondi `FIVE_CENTS`) contre les rules.
  - `services.integration.test.ts` : parcours complet via les **vrais services** (inscription → publication → demande → acceptation / `RIDE_FULL` → annulation / nouvelle demande → clôture → paiements → admin). Il utilise l'émulateur Auth, désormais lancé par `npm run test:rules` (il se met en `skip` si `FIREBASE_AUTH_EMULATOR_HOST` est absent, par ex. avec un `emulators:exec --only firestore` manuel).
- Règle d'équipe : toute modification de `firestore.rules` s'accompagne d'un test, et `npm run test:rules` doit passer avant tout déploiement des rules.

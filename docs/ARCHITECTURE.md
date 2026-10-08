# Architecture — MJS Move

MJS Move est une **PWA sans serveur** : le navigateur (ou l'app installée) parle directement à Firebase (Auth + Firestore) et à des API publiques gratuites (IGN Géoplateforme, OSRM). Aucun VPS, aucun serveur Node, aucune Cloud Function (plan **Spark** gratuit).

## 1. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Client["Navigateur / PWA installée (React 19 + TS)"]
    UI["UI<br/>src/ui, src/layout, src/features"]
    APP["App<br/>src/app (router, providers, AuthGate)"]
    SVC["Services<br/>src/services (seul point d'accès Firebase)"]
    DOM["Domaine pur<br/>src/domain (pricing, geo, recurrence, format)"]
    SW["Service worker<br/>vite-plugin-pwa"]
    UI --> APP
    UI --> SVC
    UI --> DOM
    SVC --> DOM
  end

  subgraph Firebase["Firebase (plan Spark)"]
    AUTH["Authentication<br/>email / mot de passe"]
    FS["Cloud Firestore<br/>+ Security Rules"]
    HOST["Hosting<br/>(CDN, HTTPS)"]
  end

  subgraph Public["API publiques gratuites, sans clé"]
    GEO["IGN Géoplateforme<br/>géocodage France"]
    GEOCH["swisstopo SearchServer<br/>géocodage Suisse"]
    ROUTE["IGN Géoplateforme<br/>itinéraire (France)"]
    OSRM["OSRM public<br/>(Suisse / transfrontalier, fallback)"]
  end

  HOST -- "fichiers statiques (dist/)" --> Client
  SVC -- "SDK Web Firebase" --> AUTH
  SVC -- "lectures/écritures, transactions, batches" --> FS
  SVC -- "fetch (en parallèle)" --> GEO
  SVC -- "fetch (en parallèle)" --> GEOCH
  SVC -- fetch --> ROUTE
  SVC -. "IGN KO ou point hors France" .-> OSRM

  subgraph CICD["GitHub (CPNmjs/MJS-Move)"]
    GH["main"] --> CI["Actions : lint, typecheck,<br/>tests, rules tests, build"] --> DEP["action-hosting-deploy"]
  end
  DEP --> HOST
```

## 2. Stack

| Couche | Choix |
|---|---|
| Langage | TypeScript **strict** (~6.0) |
| Framework UI | React 19 + React Router 7 (`react-router-dom`) |
| Build | Vite 8, alias `@/` → `src/` |
| Style | Tailwind CSS v4 (`@tailwindcss/vite`), identité MJS (rouge `#D70215`, anthracite `#1A1A1A`, gris `#626262`) |
| PWA | `vite-plugin-pwa` (manifest, icônes, service worker) |
| Backend | Firebase Auth, Cloud Firestore, Firebase Hosting, Security Rules |
| Tests | Vitest (+ Testing Library, jsdom), `@firebase/rules-unit-testing` + émulateur Firestore |
| Lint | oxlint |
| CI/CD | GitHub Actions → Firebase Hosting |

## 3. Couches et responsabilités

| Dossier | Rôle | Règle |
|---|---|---|
| `src/domain/types.ts` | Modèle de données partagé (contrat) | Source de vérité des types |
| `src/domain/pricing/` | Formules métier : carburant, parking, coût trajet, coefficient, parts, arrondis, snapshot | Fonctions **pures**, testées, sans Firebase ni React |
| `src/domain/geo/`, `recurrence/`, `format.ts` | Haversine, arrondi de position, dépliage des récurrences, formatage des montants en CHF (Intl `fr-CH`, « 4.16 CHF »), dates en français, fuseau `Europe/Zurich` | Pures |
| `src/services/contracts.ts` | Interfaces des services consommés par l'UI + `AppError` | Contrat |
| `src/services/*` | Implémentation Firebase / API géo, réexportée par `src/services/index.ts` | **Seul** code qui importe `firebase/*` |
| `src/lib/firebase.ts` | Initialisation du SDK depuis `import.meta.env.VITE_FIREBASE_*`, connexion aux émulateurs si `VITE_USE_EMULATORS=true` | — |
| `src/app/` | Router, providers, garde d'authentification | — |
| `src/ui/`, `src/layout/` | Design system (composants réutilisables), AppShell, navigation mobile (bottom nav) / desktop (sidebar) | Aucune formule métier |
| `src/features/<domaine>/` | Écrans par domaine fonctionnel (trajets, réservations, paiements, admin…) | Appellent `@/services` et `@/domain` |
| `firestore.rules` | Autorisations et invariants (voir [SECURITE_FIRESTORE.md](./SECURITE_FIRESTORE.md)) | Testées dans `tests/rules/` |
| `scripts/` | Scripts d'administration Node (firebase-admin) : seed des paramètres, promotion du premier admin | Exécutés en local uniquement |

## 4. Intégrité sans Cloud Functions

Le plan Spark n'autorise pas les Cloud Functions. L'intégrité repose donc sur :

1. **Identifiants déterministes** : `bookings/{rideId}_{passengerId}` (une seule demande par passager et trajet), `payments/{bookingId}` (un seul paiement par réservation).
2. **Transactions client** : l'acceptation d'une demande relit le trajet et incrémente `rides.seatsTaken` dans la même transaction → la « dernière place » ne peut pas être attribuée deux fois (erreur `RIDE_FULL`).
3. **Transactions / batches atomiques** : la clôture d'un trajet fige `finalShares`, passe le trajet en COMPLETED, clôt les demandes en attente et crée tous les `payments` dans **une seule transaction** ; publication des occurrences, mises à jour de profil (users + publicProfiles) et validation groupée des paiements se font en batch. Chaque action sensible écrit son `auditLogs` dans la même transaction/batch.
4. **Security Rules** : elles vérifient propriétaire, transitions de statut autorisées, `seatsTaken <= seatsTotal`, rôle ADMIN pour `appSettings`, etc. Le client n'est jamais considéré comme fiable.
5. **Snapshot** : à la publication, les paramètres utilisés (prix carburant, jours travaillés, consommation, parking, péage, distance, arrondi) sont figés dans `rides.snapshot` ; une modification ultérieure de `appSettings` n'affecte pas les trajets déjà publiés.

## 5. Flux principaux

```mermaid
sequenceDiagram
  autonumber
  participant D as Conducteur
  participant P as Passager
  participant S as Services (client)
  participant F as Firestore
  D->>S: publishRides(draft)
  S->>S: buildRideSnapshot() (domain/pricing)
  S->>F: rides/{id} (status OPEN, snapshot figé)
  P->>S: searchRides() / requestSeat(rideId)
  S->>F: bookings/{rideId}_{uid} (PENDING)
  D->>S: acceptBooking(bookingId)
  S->>F: transaction : booking CONFIRMED + rides.seatsTaken++ (refus si plein)
  D->>S: completeRide(rideId)
  S->>S: computeFinalShares() (domain/pricing)
  S->>F: transaction : rides.finalShares + status COMPLETED + payments/{bookingId} PENDING
  D->>S: markReceived([paymentIds])
  S->>F: payments.status RECEIVED (conducteur uniquement)
```

Aucun paiement n'est effectué dans l'application : elle ne fait que **suivre** les sommes dues et reçues.

## 6. Géolocalisation et distances

- Géocodage / autocomplétion **France + Suisse** : IGN Géoplateforme `https://data.geopf.fr/geocodage/search` et swisstopo `https://api3.geo.admin.ch/rest/services/api/SearchServer`, interrogés **en parallèle** (timeout 6 s chacun), résultats fusionnés et dédoublonnés. La Suisse passe en premier si la saisie contient un NPA ou un canton. Une source suffit si l'autre est indisponible.
- Distance routière : IGN `https://data.geopf.fr/navigation/itineraire` (France). Si l'IGN échoue, ou si un point est « aimanté » à plus de 500 m (point en Suisse, trajet transfrontalier), le service passe à **OSRM public**. Dernier recours : vol d'oiseau × 1,3 (`distanceSource: 'ESTIMATED'`).
- La distance est calculée **à la création** du trajet et stockée (`snapshot.roadDistanceKm`) ; elle n'est jamais recalculée à l'affichage.
- Le tri des trajets par proximité utilise la distance vol d'oiseau (haversine) entre le domicile du passager (lu dans son propre document privé) et le départ arrondi du trajet.

Détails, quotas et alternatives : [DEPENDANCES_EXTERNES.md](./DEPENDANCES_EXTERNES.md).

## 7. Confidentialité by design

- Adresse précise, coordonnées du domicile et téléphone : uniquement dans `users/{uid}` (lecture : propriétaire + ADMIN).
- Profil public `publicProfiles/{uid}` : prénom, nom, initiales, **commune**, véhicule.
- Départ d'un trajet : position arrondie à 3 décimales (~100 m).
- Accès sur validation : tout compte est créé inactif et n'accède aux données qu'après validation par un ADMIN (voir [SECURITE_FIRESTORE.md §5](./SECURITE_FIRESTORE.md#5-validation-des-inscriptions-par-un-admin)).

## 8. Environnements

| Environnement | Projet Firebase | Usage |
|---|---|---|
| Local | émulateurs (`demo-mjs-move`) ou projet dev | Développement, tests des règles |
| Développement | `mjs-move-dev` (alias `dev`) | Recette, previews de PR |
| Production | `mjs-move-prod` (alias `prod`) | Collaborateurs MJS |

Les deux projets existent sur le compte Google dédié à MJS Move, avec Firestore en `europe-west6` (Zurich) ; les alias sont dans `.firebaserc`. Voir [FIREBASE.md](./FIREBASE.md) et [DEPLOIEMENT.md](./DEPLOIEMENT.md).

## 9. Évolutivité (§61, hors V1)

L'architecture en couches permet d'ajouter plus tard : notifications push (FCM), statistiques RSE, carte, favoris, notation, SSO (Microsoft Entra via Firebase Auth / Identity Platform), exports, points de rendez-vous — sans toucher au module `pricing`.

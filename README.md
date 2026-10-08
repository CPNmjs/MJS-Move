# MJS Move

[![CI](https://github.com/CPNmjs/MJS-Move/actions/workflows/ci.yml/badge.svg)](https://github.com/CPNmjs/MJS-Move/actions/workflows/ci.yml)
[![Deploy](https://github.com/CPNmjs/MJS-Move/actions/workflows/deploy.yml/badge.svg)](https://github.com/CPNmjs/MJS-Move/actions/workflows/deploy.yml)

Application de **covoiturage interne** de la **Manufacture Joaillière Suisse (MJS)** — PWA mobile-first, sans serveur, gratuite à exploiter.

## Objectif

Mettre en relation les ~200 collaborateurs MJS pour partager leurs trajets domicile ↔ MJS :

- les conducteurs publient leurs trajets (uniques ou récurrents) ;
- les passagers trouvent les trajets proches de leur domicile et demandent une place ;
- le conducteur accepte ou refuse les demandes (gestion de la dernière place sans surréservation) ;
- le coût réel du trajet (carburant + parking + péage) est calculé automatiquement **en francs suisses (CHF)** et réparti entre passagers selon leur distance relative (arrondi par défaut aux 5 centimes) ;
- la destination par défaut est le site MJS : **Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates** (Genève) ;
- les sommes dues / reçues sont **suivies** (aucun paiement bancaire dans l'application) ;
- les inscriptions sont **validées par un administrateur** avant tout accès aux données ;
- un espace administrateur gère les utilisateurs (dont les comptes en attente), les paramètres globaux (prix du carburant, jours travaillés, adresse MJS, arrondis) et les trajets.

## Architecture

PWA React/TypeScript hébergée sur **Firebase Hosting**, qui parle directement à **Firebase Auth** et **Cloud Firestore** (plan Spark, **sans Cloud Functions**). L'intégrité est garantie par des transactions/batches côté client, des identifiants déterministes et des **Security Rules** testées. Géocodage **France + Suisse** via les API publiques gratuites et sans clé de l'**IGN Géoplateforme** et de **swisstopo** (`api3.geo.admin.ch`), interrogées en parallèle ; distances routières via l'IGN, avec repli **OSRM** (trajets transfrontaliers / Suisse) puis vol d'oiseau × 1,3.

```
UI (src/ui, src/layout, src/features)  ──►  services (src/services)  ──►  Firebase Auth / Firestore
          │                                        │                       IGN Géoplateforme, swisstopo, OSRM
          └──────────►  domaine pur (src/domain : pricing, geo, recurrence, format)
```

Détails et schémas : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Stack

| | |
|---|---|
| Front | React 19, React Router 7, TypeScript strict, Vite 8, Tailwind CSS v4, vite-plugin-pwa |
| Backend managé | Firebase Authentication (email/mot de passe), Cloud Firestore, Firebase Hosting, Security Rules |
| Tests | Vitest, Testing Library, `@firebase/rules-unit-testing` + émulateurs Firestore et Auth |
| Qualité | oxlint, `tsc -b` |
| CI/CD | GitHub Actions → Firebase Hosting |

## Installation

Prérequis : **Node.js 22 LTS**, **Java 21** (émulateurs), Git. Guide complet : [docs/INSTALLATION.md](docs/INSTALLATION.md).

```powershell
gh repo clone CPNmjs/MJS-Move
cd MJS-Move
npm ci
Copy-Item .env.example .env.development.local   # puis compléter les valeurs
```

### Dépendances

- Runtime : `react`, `react-dom`, `react-router-dom`, `firebase`, `clsx`.
- Dev : `vite`, `@vitejs/plugin-react`, `tailwindcss` + `@tailwindcss/vite`, `vite-plugin-pwa`, `typescript`, `vitest` (+ coverage, jsdom, Testing Library), `oxlint`, `firebase-tools`, `@firebase/rules-unit-testing`, `firebase-admin` (scripts).
- Services externes (tous gratuits, sans clé payante) : voir [docs/DEPENDANCES_EXTERNES.md](docs/DEPENDANCES_EXTERNES.md).

## Firebase

Deux projets **existants**, créés sur le compte Google dédié à MJS Move : **dev** (`mjs-move-dev`) et **prod** (`mjs-move-prod`), alias `dev` / `prod` dans `.firebaserc`, Firestore en **`europe-west6` (Zurich)**. Services utilisés : Authentication *e-mail/mot de passe*, Firestore, Hosting. Procédure, App Check optionnel et estimation des quotas Spark (≈ 16 % des lectures gratuites en usage nominal) : [docs/FIREBASE.md](docs/FIREBASE.md).

> CLI Firebase : utiliser **uniquement le compte Google pro dédié**, associé à ce dossier via `npx firebase login:add` puis `npx firebase login:use <compte-google-dédié-mjs-move>` (n'affecte pas les autres projets du poste). La CI utilise un compte de service.

## Variables d'environnement

Noms dans `.env.example` (aucune valeur réelle versionnée) :

| Variable | Rôle |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Config Web Firebase du projet ciblé |
| `VITE_USE_EMULATORS` | `true` → émulateurs locaux (Auth 9099, Firestore 8080, projet `demo-mjs-move`) |
| `VITE_EMULATOR_HOST` | facultatif, hôte des émulateurs (défaut `127.0.0.1`) |

Valeurs locales dans `.env.development.local` / `.env.production.local` (ignorés par Git) ; en CI dans les *Variables* GitHub. Seule la clé du compte de service est un secret (`FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_PROD` / `_DEV`).

## Développement local

```powershell
# Terminal 1 — émulateurs Auth + Firestore (UI : http://127.0.0.1:4000)
npx firebase emulators:start --only auth,firestore --project demo-mjs-move
# Terminal 2 — application (http://localhost:5173), avec VITE_USE_EMULATORS=true
npm run dev
```

## Tests

```powershell
npm test              # tests unitaires (module pricing, géo, récurrence, format…)
npm run test:rules    # Security Rules + intégration des services, émulateurs Firestore + Auth (Java requis)
npm run lint
npm run typecheck
```

## Build

```powershell
npm run build         # tsc -b + vite build → dist/ (PWA)
npm run preview       # sert dist/ localement
```

## Git workflow

- `main` : production, protégée, déployée automatiquement ; `develop` : intégration ; `feature/<sujet>` : développement.
- Commits : `feat:`, `fix:`, `ui:`, `docs:`, `chore:`, `test:` (ex. `fix: prevent overbooking`).
- Authentification GitHub via `gh auth login`, PAT fine-grained ou SSH — **jamais de mot de passe**.
- Avant chaque push : lint, typecheck, tests, build, aucun secret.

Détails : [docs/GITHUB.md](docs/GITHUB.md).

## Déploiement

`push main` → GitHub Actions (CI complète) → **Firebase Hosting** (canal live). Déploiement manuel possible :

```powershell
npm run build
npx firebase deploy --only hosting --project prod
npx firebase deploy --only firestore:rules,firestore:indexes --project prod
```

Secrets/variables GitHub, environnements et retour arrière : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

## Création du premier admin

Tout nouveau compte est créé **inactif** et doit être validé par un ADMIN (*Administration › Comptes en attente*). Le tout premier compte ne peut donc être validé par personne : on le **bootstrape** par script, avec `$env:GOOGLE_APPLICATION_CREDENTIALS` pointant vers une clé de compte de service **stockée hors du dépôt** :

```powershell
# appSettings/global — site MJS (Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates) en coordonnées,
# car swisstopo ne référence pas le n° 11 ; devise CHF, arrondi par défaut aux 5 centimes
node scripts/seed-settings.mjs --project mjs-move-prod --mjs-label "Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates" --mjs-city "Plan-les-Ouates" --mjs-postcode "1228" --mjs-lat 46.16647 --mjs-lng 6.10758
# (plafond anti-fraude du parking annuel : 2400 CHF/an par défaut, --max-parking <CHF> | none)
# projet déjà initialisé : ne régler que ce plafond (merge) → --set-max-parking 2400
# ... s'inscrire dans l'application (écran « en attente de validation »), puis :
node scripts/promote-admin.mjs --project mjs-move-prod --email prenom.nom@mjsuisse.ch    # role=ADMIN + active=true
```

Les inscrits suivants sont validés depuis l'application par cet ADMIN.

Pas à pas : [docs/INSTALLATION.md#6-premier-administrateur](docs/INSTALLATION.md#6-premier-administrateur).

## Structure des dossiers

```
mjs-move/
├─ .github/workflows/      ci.yml, deploy.yml, preview.yml
├─ docs/                   documentation technique (+ COORDINATION.md)
├─ public/                 manifest, icônes PWA, logo MJS (public/brand)
├─ scripts/                scripts d'administration Node (firebase-admin)
├─ src/
│  ├─ app/                 router, providers, garde d'authentification
│  ├─ domain/              types.ts + modules purs : pricing/, geo/, recurrence/, format.ts
│  ├─ features/            écrans par domaine : auth, onboarding, home, rides (recherche),
│  │                       offer (publication), my-rides, payments, profile, admin
│  ├─ layout/              AppShell, navigation mobile / desktop
│  ├─ lib/firebase.ts      initialisation Firebase (+ émulateurs)
│  ├─ services/            contrats + implémentations Firebase / géo (seul accès à Firebase)
│  ├─ styles/              thème Tailwind / tokens MJS
│  └─ ui/                  design system (guide : src/ui/README.md, vitrine /design en dev)
├─ tests/rules/            tests des Security Rules
├─ firebase.json, .firebaserc, firestore.rules, firestore.indexes.json
├─ .env.example
└─ vite.config.ts, vitest.rules.config.ts, tsconfig*.json
```

## Documentation

| Document | Contenu |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Couches, flux, intégrité sans Cloud Functions |
| [INSTALLATION](docs/INSTALLATION.md) | Prérequis, variables, émulateurs, premier admin |
| [DEPLOIEMENT](docs/DEPLOIEMENT.md) | CI/CD, secrets, déploiement manuel, environnements |
| [FIREBASE](docs/FIREBASE.md) | Projets, Auth, Firestore, App Check, quotas |
| [GITHUB](docs/GITHUB.md) | Dépôt, authentification, branches, commits, protection |
| [MODELE_DONNEES](docs/MODELE_DONNEES.md) | Collections, champs, ids, index |
| [SECURITE_FIRESTORE](docs/SECURITE_FIRESTORE.md) | Règles, matrice des droits, données personnelles |
| [DEPENDANCES_EXTERNES](docs/DEPENDANCES_EXTERNES.md) | IGN, OSRM, Firebase : coût, quotas, pérennité |
| [CHANGELOG](CHANGELOG.md) | Historique des versions |

---
Projet interne MJS — dépôt privé `CPNmjs/MJS-Move`.

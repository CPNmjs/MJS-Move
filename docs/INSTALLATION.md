# Installation et développement local

## 1. Prérequis

| Outil | Version | Usage | Installation (Windows) |
|---|---|---|---|
| Node.js | **22 LTS** (≥ 20.19 requis par Vite 8) | Build, dev, tests | `winget install OpenJS.NodeJS.LTS` |
| npm | fourni avec Node | Dépendances | — |
| Java (JDK) | **21** (Temurin) | Émulateurs Firebase (tests des règles) | `winget install EclipseAdoptium.Temurin.21.JDK` |
| Git | récent | Versionnement | `winget install Git.Git` |
| GitHub CLI | récent (optionnel) | Auth GitHub sans mot de passe | `winget install GitHub.cli` |
| Firebase CLI | fournie en devDependency (`firebase-tools`) | Émulateurs, déploiement | `npx firebase …` (pas d'installation globale nécessaire) |

Vérifier : `node -v`, `java -version`, `git --version`.

## 2. Récupérer le projet

```powershell
gh repo clone CPNmjs/MJS-Move "C:\DEV\MJS Mobility\mjs-move"
cd "C:\DEV\MJS Mobility\mjs-move"
npm ci
```

## 3. Variables d'environnement

Le fichier versionné `.env.example` liste **uniquement les noms** des variables. Copier-le dans un fichier local **non versionné** :

```powershell
Copy-Item .env.example .env.development.local
```

| Variable | Description |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` de la config Web Firebase |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` (ex. `mjs-move-dev.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` (ex. `mjs-move-dev`) |
| `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |
| `VITE_USE_EMULATORS` | `true` → le SDK se connecte aux émulateurs locaux (Auth `:9099`, Firestore `:8080`) ; les `VITE_FIREBASE_*` peuvent alors rester vides (projet `demo-mjs-move`) ; `false`/absent → vrai projet |
| `VITE_EMULATOR_HOST` | (facultatif, commenté) hôte des émulateurs, défaut `127.0.0.1` — utile pour tester depuis un smartphone sur le réseau local |

Où trouver les valeurs : console Firebase → *Paramètres du projet* → *Vos applications* → app Web → `firebaseConfig`.

Fichiers chargés par Vite : `.env.local` (tous modes), `.env.development.local` (`npm run dev`), `.env.production.local` (`npm run build`). Tous les `.env*` sauf `.env.example` sont ignorés par Git. `.env.example` suggère `.env.local` ; c'est valable, mais si vous y mettez `VITE_USE_EMULATORS=true`, un `npm run build` local ciblera aussi les émulateurs : préférez `.env.development.local` pour le dev et `.env.production.local` pour un build de prod manuel.

> Pour travailler **uniquement avec les émulateurs**, seul `VITE_USE_EMULATORS=true` est nécessaire (`src/lib/firebase.ts` utilise alors des valeurs `demo-*`).

Le SDK Firestore est initialisé avec un **cache persistant IndexedDB multi-onglets** (`src/lib/firebase.ts`) : lecture hors ligne et moins de lectures facturées.

## 4. Lancer en local

### a) Avec les émulateurs (recommandé, aucune donnée réelle)

Terminal 1 :
```powershell
npx firebase emulators:start --only auth,firestore --project demo-mjs-move
# UI des émulateurs : http://127.0.0.1:4000
# Pour conserver les données entre deux sessions :
# npx firebase emulators:start --only auth,firestore --project demo-mjs-move --import=./emulator-data --export-on-exit
```
Terminal 2 :
```powershell
npm run dev        # http://localhost:5173
```
Initialiser les paramètres globaux dans l'émulateur (voir §6) puis créer un compte depuis l'application.

### b) Contre le projet Firebase de dev
`VITE_USE_EMULATORS=false` et config du projet `mjs-move-dev` dans `.env.development.local`, puis `npm run dev`.

## 5. Scripts npm

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de dev Vite (HMR) |
| `npm run lint` | oxlint |
| `npm run typecheck` | `tsc -b` (TypeScript strict) |
| `npm test` | Tests unitaires Vitest (`src/**/*.test.ts(x)` : pricing, géo, récurrence, format…) |
| `npm run test:watch` | Vitest en mode watch |
| `npm run test:rules` | Tests des Security Rules + test d'intégration des services : lance les émulateurs Firestore et Auth (projet `demo-mjs-move`) et exécute `vitest.rules.config.ts` (`tests/rules/`). **Java requis.** |
| `npm run build` | Typecheck + build de production dans `dist/` (PWA incluse) |
| `npm run preview` | Sert `dist/` localement pour vérifier le build / l'installation PWA |

Couverture : `npx vitest run --coverage` (rapport dans `coverage/`, ignoré par Git).

## 6. Premier administrateur

Les scripts d'administration utilisent **firebase-admin** et un compte de service **jamais versionné**.

Prérequis : `firebase-admin` (devDependency, installé par `npm ci`).

1. Console Firebase → *Paramètres du projet* → *Comptes de service* → *Générer une nouvelle clé privée*. Enregistrer le fichier **hors du dépôt**, par ex. `C:\secrets\mjs-move-sa.json`.
2. Dans PowerShell (session courante uniquement) :
   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secrets\mjs-move-sa.json"
   ```
   Pour l'émulateur, pas de clé :
   ```powershell
   $env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"; $env:FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
   # et utiliser --project demo-mjs-move
   ```
3. Initialiser les paramètres globaux `appSettings/global` (devise **CHF** ; prix carburant 2.00 CHF/L, 52 semaines, 5 j/sem., 6 sem. de congés, 2 jours fériés supplémentaires → 228 jours, **arrondi aux 5 centimes** (`FIVE_CENTS`, usage suisse), parking et péage inclus) avec l'adresse MJS, destination par défaut des trajets : **Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates** (Genève). swisstopo ne référence pas le n° 11 et l'option `--mjs-address` ne géocode que via l'IGN (France) : passer les **coordonnées** :
   ```powershell
   # Site MJS de Plan-les-Ouates (recommandé ; --dry-run pour simuler)
   node scripts/seed-settings.mjs --project mjs-move-prod --mjs-label "Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates" --mjs-city "Plan-les-Ouates" --mjs-postcode "1228" --mjs-lat 46.16647 --mjs-lng 6.10758
   # Variante : adresse française géocodée via l'IGN (vérifier le résultat affiché)
   node scripts/seed-settings.mjs --project mjs-move-prod --mjs-address "<adresse postale en France>"
   ```
   Options : `--force` (écrase un document existant), `--dry-run` (affiche sans écrire), `--max-parking <CHF>` (plafond anti-fraude du coût annuel de parking pris en compte ; défaut **2400** CHF/an, `none` = aucun plafond).
   Projet **déjà initialisé** (document existant, rien n'est écrasé sans `--force`) : pour ajouter / modifier uniquement le plafond du parking (merge, audit `SETTINGS_UPDATED`) :
   ```powershell
   node scripts/seed-settings.mjs --project mjs-move-dev --set-max-parking 2400   # "none" pour le retirer
   ```
   Le plafond reste ensuite modifiable dans *Administration → Paramètres tarifaires*.
4. S'inscrire normalement dans l'application avec son e-mail professionnel. Comme tout nouveau compte, il est créé **inactif** et l'application affiche l'écran « compte en attente de validation ».
5. Bootstraper ce premier compte (aucun ADMIN n'existe encore pour le valider) :
   ```powershell
   node scripts/promote-admin.mjs --project mjs-move-prod --email prenom.nom@mjsuisse.ch
   # → role = ADMIN et active = true ; --demote pour repasser USER
   ```
   Alternative sans script : console Firebase → Firestore → `users/{uid}` → `role` = `ADMIN`, `active` = `true` (et `publicProfiles/{uid}.active` = `true`) ; uid visible dans *Authentication → Utilisateurs*.
6. L'écran d'attente se lève et le menu Administration apparaît. Ensuite, les nouveaux inscrits sont validés depuis *Administration → Comptes en attente*, et les ADMIN suivants sont nommés depuis *Administration → Utilisateurs*.
7. Supprimer la clé JSON locale (ou la révoquer dans la console) une fois l'opération terminée, puis `Remove-Item Env:GOOGLE_APPLICATION_CREDENTIALS`.

## 7. Problèmes fréquents

| Symptôme | Cause / solution |
|---|---|
| `npm run test:rules` : *Could not spawn java* | Installer le JDK 21 et rouvrir le terminal (`java -version`). Sans droits administrateur : extraire l'archive ZIP Temurin 21 (JRE) dans `%LOCALAPPDATA%\Programs\temurin-jre21`, puis pour la session : `$env:JAVA_HOME = "<dossier jdk-21…-jre extrait>"; $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"`. |
| Port 8080 déjà utilisé | Fermer l'autre processus ou changer le port dans `firebase.json` (`emulators.firestore.port`) **et** dans `src/lib/firebase.ts`. |
| `auth/invalid-api-key` | Variables `VITE_FIREBASE_*` absentes : vérifier `.env.development.local` et redémarrer `npm run dev`. |
| `Missing or insufficient permissions` | Rules non déployées sur le projet ou utilisateur `active=false`. |
| `The query requires an index` | Ajouter l'index proposé dans `firestore.indexes.json` puis `npx firebase deploy --only firestore:indexes`. |
| Ancienne version affichée après déploiement | Cache du service worker : recharger deux fois ou fermer/rouvrir la PWA. |

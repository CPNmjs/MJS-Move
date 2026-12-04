# Déploiement — MJS Move

Chaîne cible (§59) : **GitHub `main` → GitHub Actions (CI) → Firebase Hosting**.

```
push main ──► deploy.yml
               ├─ job ci (réutilise ci.yml) : npm ci → lint → typecheck → test → build  +  test:rules (Java 21)
               ├─ job hosting (environnement "production") : build avec vars prod → action-hosting-deploy (channel live)
               └─ job firestore (optionnel, si DEPLOY_FIRESTORE_RULES=true) : firebase deploy --only firestore:rules,firestore:indexes
PR ──────► ci.yml (+ preview.yml optionnel : canal de prévisualisation sur le projet dev)
```

## 1. Workflows

| Fichier | Déclencheur | Rôle |
|---|---|---|
| `.github/workflows/ci.yml` | push sur toute branche ≠ `main`, pull request, appel depuis deploy.yml, manuel | Lint (oxlint), typecheck (`tsc -b`), tests unitaires (Vitest), build, tests des Security Rules sur émulateur (projet `demo-mjs-move`, aucun secret) |
| `.github/workflows/deploy.yml` | push sur `main`, `workflow_dispatch` | Rejoue la CI, puis build prod et déploie Hosting (canal `live`) ; déploie optionnellement rules + index |
| `.github/workflows/preview.yml` | pull request (si `ENABLE_PR_PREVIEW=true`) | Canal de preview Firebase (expire en 7 jours) sur le projet **dev**, URL commentée dans la PR |

Si la CI échoue, rien n'est déployé.

## 2. Secrets et variables GitHub

Créer deux **Environments** : *Settings* → *Environments* → `production` et `development`. Pour `production`, ajouter une *Deployment protection rule* « Deployment branches : `main` only » (et éventuellement *Required reviewers* pour un déploiement semi-automatique).

### Secrets (*Environment secrets*)

| Nom | Environnement | Contenu |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_PROD` | dépôt | Clé du compte de service du projet **prod** (créée par `firebase init hosting:github --project mjsmoveprod`) |
| `FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_DEV` | dépôt | Clé du compte de service du projet **dev** (previews de PR) |

`GITHUB_TOKEN` est fourni automatiquement par Actions (rien à créer).

### Variables (*Environment variables* — non secrètes)

| Nom | `production` | `development` |
|---|---|---|
| `FIREBASE_PROJECT_ID` | `mjsmoveprod` | `mjsmovedev` |
| `VITE_FIREBASE_API_KEY` | config Web prod | config Web dev |
| `VITE_FIREBASE_AUTH_DOMAIN` | `mjsmoveprod.firebaseapp.com` | `mjsmovedev.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `mjsmoveprod` | `mjsmovedev` |
| `VITE_FIREBASE_STORAGE_BUCKET` | config Web prod | config Web dev |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | config Web prod | config Web dev |
| `VITE_FIREBASE_APP_ID` | config Web prod | config Web dev |

### Variables de dépôt (*Repository variables*)

| Nom | Valeur | Rôle |
|---|---|---|
| `DEPLOY_FIRESTORE_RULES` | `true` | Déploie rules/index en CI. **Au niveau dépôt** : le `if:` d'un job est évalué avant le chargement des variables de l'environnement `production`, une variable d'environnement n'y est pas visible |
| `ENABLE_PR_PREVIEW` | `true` / absent | Active `preview.yml` |
| `VITE_FIREBASE_*` | (facultatif) config dev | Utilisées par le build de `ci.yml` ; sinon valeurs factices (le build n'a pas besoin d'un vrai projet) |

`VITE_USE_EMULATORS` n'est **jamais** défini en CI/prod (absent = SDK connecté au vrai projet).

> La config Web Firebase est publique par nature (présente dans le JS livré). Elle est stockée en *Variables* et non en *Secrets* ; seule la clé du compte de service est un vrai secret.

### Créer le compte de service

Méthode simple (crée le compte de service, la clé et le secret GitHub) :
```powershell
# Dans le dossier du projet, avec le compte Google PRO associé (jamais le compte perso) :
npx firebase login:add
npx firebase login:use <compte-google-dédié-mjs-move>
npx firebase init hosting:github --project prod
# Dépôt : CPNmjs/MJS-Move ; refuser l'écrasement des workflows existants (ils sont déjà dans .github/workflows)
```
La CLI crée un secret nommé `FIREBASE_SERVICE_ACCOUNT_<PROJECT_ID>` au niveau **dépôt** (`..._MJS_MOVE_PROD`, `..._MJS_MOVE_DEV`), utilisé tel quel par les workflows. Lancer la commande avec `--project mjsmoveprod`, répondre **No** à la génération de workflows, puis annuler les modifications qu'elle apporte à `firebase.json`, `.firebaserc` et `.github/workflows/` (`git checkout -- .` + suppression du workflow généré).

Méthode manuelle : Google Cloud Console du projet → *IAM* → *Comptes de service* → *Créer* `github-deploy` avec les rôles :
- **Firebase Hosting Admin** (obligatoire),
- **API Keys Viewer** et **Service Account User** (requis par action-hosting-deploy),
- **Firebase Rules Admin** + **Cloud Datastore Index Admin** + **Service Usage Consumer** (uniquement si `DEPLOY_FIRESTORE_RULES=true`).

Le compte `firebase-adminsdk-fbsvc@<projet>.iam.gserviceaccount.com` créé par défaut (clé générée depuis *Paramètres du projet › Comptes de service*) déploie Hosting mais **pas** les règles : sans ces trois rôles, `firebase deploy --only firestore` échoue en 403 (`serviceusage.services.get`). Les ajouter dans *Google Cloud Console › IAM* (crayon sur la ligne du compte).

Puis *Clés* → *Ajouter une clé* → JSON → coller le contenu dans le secret GitHub → **supprimer le fichier local**. Ne jamais committer ce JSON (il est couvert par `.gitignore` : `service-account*.json`, `*-credentials.json`).

## 3. Première mise en production (checklist)

1. Projets Firebase `mjsmovedev` et `mjsmoveprod` (déjà créés sur le compte Google dédié) configurés : Auth e-mail/mot de passe, Firestore `europe-west6` — [FIREBASE.md](./FIREBASE.md).
2. `.firebaserc` : vérifier les alias `dev` → `mjsmovedev`, `prod` → `mjsmoveprod`.
3. Déployer les règles et index **avant** d'ouvrir l'accès :
   ```powershell
   npm run test:rules
   npx firebase deploy --only firestore:rules,firestore:indexes --project prod
   ```
4. Initialiser `appSettings/global` : `node scripts/seed-settings.mjs --project mjsmoveprod --mjs-label "Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates" --mjs-city "Plan-les-Ouates" --mjs-postcode "1228" --mjs-lat 46.16647 --mjs-lng 6.10758` (coordonnées : swisstopo ne référence pas le n° 11 ; devise CHF, arrondi par défaut aux 5 centimes) (voir [INSTALLATION.md](./INSTALLATION.md#6-premier-administrateur)).
5. Secrets / variables GitHub configurés (§2).
6. Push (ou merge de PR) sur `main` → onglet *Actions* → workflow **Deploy** vert → URL `https://<projet>.web.app`.
7. Se créer un compte dans l'application (il reste **en attente de validation**), puis le bootstraper comme premier ADMIN : `node scripts/promote-admin.mjs --project mjsmoveprod --email <email>` (passe `role=ADMIN` et `active=true`).
8. Vérifier le parcours de recette (§65 de la spec) : inscription → écran d'attente → validation par l'ADMIN (*Comptes en attente*) → adresse, véhicule, publication, demande, acceptation, clôture, paiement.

## 4. Déploiement manuel (sans CI)

Depuis un poste développeur dont le dossier du projet est associé au **compte Google pro dédié** — jamais le compte Firebase personnel éventuellement connecté pour d'autres projets (détails : [FIREBASE.md §1 bis](./FIREBASE.md#1-bis-compte-google-dédié-pour-la-cli-firebase-obligatoire)) :

```powershell
# 0. Compte CLI (une fois par poste, dans le dossier du projet ; n'affecte pas les autres projets)
npx firebase login:add
npx firebase login:use <compte-google-dédié-mjs-move>
npx firebase login:list          # vérifier avant tout deploy

# 1. Variables de prod dans .env.production.local (hors Git), mêmes noms que .env.example, avec VITE_USE_EMULATORS=false
#    (Vite charge aussi .env.local en mode production : ne pas y laisser VITE_USE_EMULATORS=true, préférer .env.development.local pour le dev)
# 2. Vérifications
npm ci
npm run lint; if ($?) { npm run typecheck }; if ($?) { npm test }; if ($?) { npm run test:rules }
# 3. Build en mode production (lit .env.production.local)
npm run build
# 4. Déploiement
npx firebase deploy --only hosting --project prod
npx firebase deploy --only firestore:rules,firestore:indexes --project prod
# ou tout d'un coup :
npx firebase deploy --project prod
```

Prévisualisation manuelle sans toucher la prod : `npx firebase hosting:channel:deploy recette --expires 7d --project dev`.

## 5. Règles et index Firestore

- Sources : `firestore.rules`, `firestore.indexes.json` (référencés par `firebase.json`).
- **Toujours** lancer `npm run test:rules` avant de déployer des règles.
- Déployer d'abord sur `dev`, vérifier l'application, puis `prod`.
- La création d'un index composite peut prendre quelques minutes : déployer les index **avant** le code qui en a besoin. Une requête sans index échoue avec un lien de création dans la console du navigateur — reporter alors l'index dans `firestore.indexes.json` (ne pas le créer seulement à la main dans la console, il serait perdu).
- Les rules ne sont pas versionnées par Firebase de manière exploitable : le dépôt Git fait foi ; un retour arrière = redéployer la version précédente du fichier.

## 6. Environnements dev / prod

| | Local | Dev | Prod |
|---|---|---|---|
| Firebase | émulateurs `demo-mjs-move` (`VITE_USE_EMULATORS=true`) ou projet dev | `mjsmovedev` | `mjsmoveprod` |
| Fichier d'env | `.env.development.local` (`VITE_USE_EMULATORS=true`) | `.env.development.local` | `.env.production.local` / vars GitHub `production` |
| Déploiement | — | manuel ou preview de PR | automatique sur `main` |
| Données | jetables | de test | réelles (données personnelles) |

Ne jamais copier des données de prod (adresses personnelles) vers dev.

## 7. Retour arrière

- **Hosting** : console Firebase → *Hosting* → *Historique des versions* → *Restaurer* sur la version précédente (instantané), ou `git revert` + push sur `main`.
- **Rules** : `git revert` du commit fautif puis redéploiement des rules.
- **Données** : voir §7 bis.

## 7 bis. Sauvegardes des données

Sur le plan **Spark**, Firestore n'offre ni export géré (`gcloud firestore export`), ni sauvegardes planifiées, ni restauration à un instant donné (PITR) : ces fonctions exigent **Blaze**. Deux options :

### Option A — Export manuel (Spark, gratuit) : recommandée en V1

Fréquence suggérée : **hebdomadaire** + avant chaque déploiement modifiant les rules ou le modèle de données. Responsable : un ADMIN technique.

1. Poste de confiance, dossier projet associé au compte Google dédié ; clé de compte de service **hors du dépôt** (`$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secrets\mjsmoveprod-sa.json"`).
2. Export Firestore en JSON avec un script firebase-admin qui parcourt les collections `users`, `publicProfiles`, `rides`, `bookings`, `payments`, `appSettings`, `auditLogs` (pagination par 500, `Timestamp` sérialisés en ISO 8601) et écrit **hors du dépôt**, par ex. `C:\secrets\backups\mjsmoveprod-AAAA-MM-JJ.json`.
   > Ce script (`scripts/backup-firestore.mjs`) **n'existe pas encore** : **À COMPLÉTER** (backend). Coût : une lecture par document (≈ quelques milliers), largement dans le quota journalier.
3. Export des comptes Auth (fonctionne sur Spark) :
   ```powershell
   npx firebase auth:export C:\secrets\backups\auth-AAAA-MM-JJ.json --format=json --project prod
   ```
   Le fichier contient les e-mails et les **hachages de mots de passe** : le traiter comme un secret.
4. **Chiffrer** immédiatement les fichiers (ils contiennent adresses, coordonnées et téléphones, §45), par ex. avec 7-Zip en AES-256 et noms de fichiers chiffrés :
   ```powershell
   & "C:\Program Files\7-Zip\7z.exe" a -t7z -mhe=on -p "C:\secrets\backups\mjsmoveprod-AAAA-MM-JJ.7z" C:\secrets\backups\*.json
   Remove-Item C:\secrets\backups\*.json
   ```
   Mot de passe conservé dans le gestionnaire de mots de passe de MJS, jamais à côté de l'archive.
5. Stocker l'archive sur un emplacement MJS à accès restreint (partage IT / coffre), **jamais dans Git** ni sur un poste partagé. Rétention suggérée : 8 hebdomadaires + 12 mensuelles.
6. **Tester la restauration** une fois par trimestre sur l'émulateur (`demo-mjs-move`) ou le projet dev — jamais de données réelles laissées en dev après le test (supprimer le jeu restauré).

Restauration en prod (incident) : script d'import inverse (firebase-admin, écritures en batch de 500, **À COMPLÉTER** avec le script d'export) et `npx firebase auth:import` (avec les paramètres de hachage du projet, *Authentication → menu ⋮ → Paramètres de hachage du mot de passe*).

### Option B — Passage au plan Blaze (export géré)

Si les données deviennent critiques : passer `mjsmoveprod` en **Blaze** (le quota gratuit reste inclus ; poser une **alerte budgétaire** à quelques francs dans Google Cloud Billing). On obtient alors :
- les **sauvegardes planifiées** Firestore (quotidiennes/hebdomadaires, rétention jusqu'à 14 semaines) : `gcloud firestore backups schedules create --database="(default)" --recurrence=weekly --day-of-week=SUN --retention=8w --project=mjsmoveprod` ;
- l'export géré vers un bucket Cloud Storage en `europe-west6` : `gcloud firestore export gs://<bucket-backups> --project=mjsmoveprod` ;
- la **PITR** (restauration à la minute sur 7 jours), optionnelle.

Coût attendu pour ce volume (< 100 Mo) : quelques centimes à quelques francs par mois. Les données personnelles restent dans la région `europe-west6`.

## 8. Cache PWA après déploiement

Le service worker (`vite-plugin-pwa`) détecte la nouvelle version au prochain chargement. `firebase.json` doit servir `index.html` et `sw.js` avec `Cache-Control: no-cache` et les assets hachés (`/assets/**`) avec un cache long — vérifier la section `hosting.headers` de `firebase.json`.

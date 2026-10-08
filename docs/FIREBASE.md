# Firebase — création et configuration des projets

MJS Move utilise **Firebase Authentication**, **Cloud Firestore** et **Firebase Hosting**, sur le plan **Spark (gratuit)**. Pas de Cloud Functions, pas de Storage.

## 1. Deux projets : dev et prod (§52)

Les deux projets **existent** : ils ont été créés sur le compte Google dédié à MJS Move (voir §1 bis), avec Firestore en `europe-west6` (Zurich).

| Alias (`.firebaserc`) | Project ID | Région Firestore | Rôle |
|---|---|---|---|
| `dev` (défaut) | `mjs-move-dev` | `europe-west6` | Développement, recette, previews de PR |
| `prod` | `mjs-move-prod` | `europe-west6` | Production |

Si un projet est recréé un jour avec un autre ID, mettre à jour `.firebaserc` et les variables GitHub `FIREBASE_PROJECT_ID` / `VITE_FIREBASE_*`.

Pour les tests locaux, l'ID `demo-mjs-move` est utilisé : le préfixe `demo-` indique à la CLI de ne contacter aucun projet réel (émulateurs uniquement).

## 1 bis. Compte Google dédié pour la CLI Firebase (obligatoire)

Les projets MJS Move appartiennent à un **compte Google dédié à MJS Move** (identifiants conservés par le responsable du projet, jamais écrits dans le dépôt). Le compte Firebase personnel éventuellement déjà connecté à la CLI sur le poste est réservé à d'autres projets et **ne doit jamais être utilisé** ici.

La CLI Firebase gère plusieurs comptes et permet d'en associer un **par dossier de projet**, sans affecter les autres projets :

```powershell
cd "C:\DEV\MJS Mobility\mjs-move"
npx firebase login:add                    # ajoute le compte pro (navigateur), sans déconnecter le compte existant
npx firebase login:list                   # vérifier les comptes connus
npx firebase login:use <compte-google-dédié-mjs-move>   # associe CE dossier au compte pro
npx firebase projects:list                # doit lister mjs-move-dev / mjs-move-prod
```

`login:use` exécuté dans le dossier du projet n'enregistre l'association que pour ce dossier : les autres projets du poste continuent d'utiliser leur compte. Vérifier avec `npx firebase login:list` avant toute commande `deploy`. Ne **pas** utiliser `firebase logout` (déconnecterait le compte des autres projets).

La CI GitHub n'utilise aucun compte personnel : elle s'authentifie avec un **compte de service** du projet (secret `FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_PROD`, voir [DEPLOIEMENT.md](./DEPLOIEMENT.md#2-secrets-et-variables-github)).

## 2. Configuration d'un projet (dev puis prod)

Les projets sont déjà créés ; cette section sert de checklist de configuration (et de procédure si un projet devait être recréé). Se connecter à <https://console.firebase.google.com> avec le **compte Google dédié** (profil de navigateur distinct pour ne pas mélanger avec un compte personnel).

1. (Recréation uniquement) *Ajouter un projet* → nom `MJS Move Dev` / `MJS Move`, ID `mjs-move-dev` / `mjs-move-prod`.
2. Google Analytics : **désactivé** (inutile, évite des données supplémentaires).
3. Plan : laisser **Spark**. Ne pas associer de compte de facturation.

### 2.1 Application Web
*Paramètres du projet* → *Vos applications* → icône `</>` → nom `mjs-move-web` → **ne pas** cocher « Firebase Hosting » ici (configuré par le dépôt). Copier l'objet `firebaseConfig` : ses champs alimentent les variables `VITE_FIREBASE_*` (voir [INSTALLATION.md](./INSTALLATION.md#variables-denvironnement)).

> La configuration Web Firebase (apiKey, appId…) n'est **pas un secret** : elle est publique dans le bundle. La sécurité repose sur les **Security Rules** et les domaines autorisés. On la garde néanmoins hors Git (`.env.local`) pour séparer dev/prod proprement.

### 2.2 Authentication — email / mot de passe
1. *Build* → *Authentication* → *Commencer*.
2. *Sign-in method* → **Adresse e-mail/Mot de passe** → Activer (laisser « lien par e-mail » désactivé).
3. *Settings* → *Domaines autorisés* : `localhost`, `<projet>.web.app`, `<projet>.firebaseapp.com` (ajoutés par défaut) + domaine personnalisé éventuel. Les canaux de preview (`<projet>--pr-*.web.app`) sont autorisés automatiquement sur les projets récents ; sinon les ajouter.
4. *Templates* : adapter en français l'e-mail de réinitialisation de mot de passe (expéditeur « MJS Move »).
5. Recommandé : *Settings* → *User actions* → désactiver la suppression de compte par l'utilisateur ; *Password policy* : longueur minimale 8.

L'inscription est ouverte côté Auth, mais **tout nouveau compte est créé inactif et doit être validé par un ADMIN** avant d'accéder aux données (voir [SECURITE_FIRESTORE.md](./SECURITE_FIRESTORE.md#5-validation-des-inscriptions-par-un-admin)).

### 2.3 Cloud Firestore — région europe-west6 (Zurich)
1. *Build* → *Firestore Database* → *Créer une base de données*.
2. Édition **Standard**, base `(default)`.
3. Emplacement : **`europe-west6` (Zurich)** — retenu pour dev et prod (proche de MJS, données hébergées en Suisse). **Ce choix est définitif** ; en cas de recréation, garder la même région dans les deux projets.
4. Démarrer en **mode production** (tout refusé) : les vraies règles sont déployées depuis le dépôt :
   ```powershell
   npx firebase deploy --only firestore:rules,firestore:indexes --project dev
   ```

### 2.4 Hosting
Rien à créer manuellement : le premier `firebase deploy --only hosting` (ou le workflow GitHub) initialise le site `<projectId>.web.app`. Domaine personnalisé (ex. `move.mjsuisse.ch`) : *Hosting* → *Ajouter un domaine personnalisé* → enregistrements DNS TXT/A chez le registrar ; certificat HTTPS automatique et gratuit.

### 2.5 Données initiales
1. Créer `appSettings/global` : `node scripts/seed-settings.mjs --project <id> --mjs-label "Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates" --mjs-city "Plan-les-Ouates" --mjs-postcode "1228" --mjs-lat 46.16647 --mjs-lng 6.10758` (site MJS en coordonnées, car swisstopo ne référence pas le n° 11 ; paramètres en CHF, arrondi par défaut `FIVE_CENTS`) (voir [INSTALLATION.md](./INSTALLATION.md#6-premier-administrateur)).
2. Créer son compte dans l'application, puis promouvoir le premier ADMIN : `node scripts/promote-admin.mjs --project <id> --email <email>`.

### 2.6 App Check (optionnel)
App Check limite l'accès à Firestore/Auth aux seules instances légitimes de l'application (réduit l'abus des quotas par un script tiers utilisant la config publique).
1. *Build* → *App Check* → enregistrer l'app Web avec **reCAPTCHA Enterprise** (gratuit jusqu'à 10 000 évaluations/mois) ou reCAPTCHA v3.
2. Ajouter côté client `initializeAppCheck(...)` dans `src/lib/firebase.ts` avec une variable `VITE_APPCHECK_SITE_KEY` — **non implémenté en V1**.
3. Activer l'**application** (*Enforce*) sur Firestore et Authentication seulement après avoir vérifié les métriques (sinon blocage des utilisateurs).
4. En local : jeton de debug (`self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`).

### 2.7 Alertes de budget
Spark ne peut pas facturer : en cas de dépassement d'un quota journalier, les opérations sont **refusées** jusqu'à la réinitialisation (minuit, heure du Pacifique ≈ 9 h à Paris). Surveiller *Firestore* → *Utilisation* et *Hosting* → *Utilisation* le premier mois.

## 3. Quotas Spark vs usage estimé (≈ 200 utilisateurs)

### 3.1 Quotas gratuits (plan Spark)

| Ressource | Quota gratuit |
|---|---|
| Firestore — lectures de documents | **50 000 / jour** |
| Firestore — écritures | **20 000 / jour** |
| Firestore — suppressions | 20 000 / jour |
| Firestore — stockage | 1 Gio |
| Firestore — sortie réseau | 10 Gio / mois |
| Hosting — stockage | 10 Go |
| Hosting — transfert | 360 Mo / jour (~10 Go / mois) |
| Authentication email/mot de passe | 50 000 utilisateurs actifs / mois |

> Une requête renvoyant 0 document coûte 1 lecture ; une agrégation `count()` coûte 1 lecture par tranche de 1 000 entrées indexées. Les lectures servies par le cache local du SDK ne sont pas facturées ; un listener `onSnapshot` coûte 1 lecture par document initial puis 1 par document modifié.

### 3.2 Hypothèses
- 200 comptes ; scénario nominal **40 utilisateurs actifs/jour** (20 %), scénario haut **200 actifs/jour**.
- 2 sessions par actif et par jour (matin / soir).
- ≈ 50 trajets OPEN sur une fenêtre de recherche de 7 jours ; pages de 20 éléments pour les historiques.

### 3.3 Lectures par session (ordre de grandeur)

| Action | Lectures |
|---|---|
| Ouverture : listener `users/{uid}` (`onSnapshot`) + `appSettings/global` | 2 |
| Accueil : compteur de demandes en attente (`count()`) + prochain trajet / réservation | ~5 |
| Recherche de trajets (fenêtre 7 j, plafond 100 trajets) + mes réservations associées | ~50 + ~5 |
| Détail d'un trajet + demandes (conducteur) | ~5 |
| Paiements (1 page de 20) + totaux (3 agrégations `sum()`) | ~25 |
| Lectures induites par les rules (`get(users/{uid})` évalué à chaque requête, `get`/`getAfter` des transitions) | ~10 |
| **Total par session** | **≈ 100** |

### 3.4 Estimation journalière

| Scénario | Lectures / jour | % quota (50 000) | Écritures / jour | % quota (20 000) |
|---|---|---|---|---|
| Nominal (40 actifs × 2 sessions × 100) | **≈ 8 000** | ~16 % | ≈ 300 | ~2 % |
| Haut (200 actifs × 2 × 100) | **≈ 40 000** | ~80 % | ≈ 1 500 | ~8 % |
| Admin (dashboard + listes paginées, quelques fois/jour) | + ~1 000 | +2 % | négligeable | — |

Écritures estimées : publication (1 par occurrence ; un trajet récurrent de 4 semaines × 5 jours = 20 écritures), demandes, acceptations (transaction = 2 écritures), clôture (1 + N paiements), validations de paiement, `auditLogs`.

Stockage : un document fait ~1 à 3 Ko → 10 000 trajets + 20 000 réservations + 20 000 paiements ≈ 100 Mo, très en dessous de 1 Gio. Hosting : bundle PWA ~0,5–1 Mo, mis en cache par le service worker → largement sous 360 Mo/jour.

**Conclusion** : le scénario nominal consomme ~16 % du quota de lectures ; même si les 200 collaborateurs utilisent l'app deux fois par jour, la marge reste d'environ 20 % (le cache persistant IndexedDB activé dans `src/lib/firebase.ts` réduit encore les relectures). Les leviers si l'usage dépasse : réduire la fenêtre de recherche, pagination plus courte, cache local (persistance IndexedDB du SDK), éviter les listeners temps réel hors écrans qui en ont besoin. En dernier recours : plan **Blaze** (paiement à l'usage, de l'ordre de quelques centimes de dollar par tranche de 100 000 lectures selon la région — le quota gratuit reste inclus ; vérifier la grille tarifaire en vigueur).

> Ces chiffres sont des **estimations** à valider avec les métriques réelles de la console (*Firestore → Utilisation*) après un mois de production.

## 4. Commandes utiles

```powershell
npx firebase login:list                    # le dossier doit être associé au compte pro (voir §1 bis)
npx firebase projects:list
npx firebase use dev                       # ou prod
npx firebase emulators:start --only auth,firestore --project demo-mjs-move
npx firebase deploy --only firestore:rules,firestore:indexes --project prod
npx firebase deploy --only hosting --project prod
npx firebase hosting:channel:deploy test --expires 3d --project dev
```

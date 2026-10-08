# GitHub — dépôt, authentification et workflow Git

GitHub est le **dépôt source principal** et la source de vérité de MJS Move.

| Élément | Valeur |
|---|---|
| Compte | `CPNmjs` (GitHub Pro) |
| Dépôt | `CPNmjs/MJS-Move` — **privé** |
| Branche stable | `main` (toujours déployable, déployée automatiquement) |
| CI/CD | GitHub Actions (`.github/workflows/`) |

## 1. Authentification — jamais de mot de passe

Le mot de passe GitHub ne doit **jamais** apparaître dans le code, un `.env`, le README, un script, un fichier de configuration ni l'historique Git. Trois méthodes acceptées :

### a) GitHub CLI (recommandé)
```powershell
winget install --id GitHub.cli
gh auth login            # GitHub.com > HTTPS > "Login with a web browser"
gh auth status
gh auth setup-git        # Git utilise gh comme credential helper
```

### b) Personal Access Token (fine-grained)
1. GitHub > *Settings* > *Developer settings* > *Personal access tokens* > *Fine-grained tokens* > *Generate new token*.
2. Resource owner : `CPNmjs` ; Repository access : *Only select repositories* > `MJS-Move`.
3. Permissions : *Contents: Read and write*, *Workflows: Read and write* (pour pousser `.github/workflows`), *Metadata: Read*.
4. Expiration courte (90 jours max). Le jeton est saisi une fois lors du premier `git push` et stocké par **Git Credential Manager** (Windows) — jamais dans un fichier du dépôt.

### c) SSH
```powershell
ssh-keygen -t ed25519 -C "<votre-email-professionnel>"
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub   # à coller dans GitHub > Settings > SSH and GPG keys
ssh -T git@github.com
git remote set-url origin git@github.com:CPNmjs/MJS-Move.git
```

## 2. Création du dépôt (une seule fois)

```powershell
cd "C:\DEV\MJS Mobility\mjs-move"
git init -b main
git add .
git status            # vérifier qu'aucun .env, service-account*.json, *.log n'apparaît
git commit -m "chore: initial project setup"
gh repo create CPNmjs/MJS-Move --private --source . --remote origin --push
git switch -c develop
git push -u origin develop
```

## 3. Branches

Modèle volontairement simple :

| Branche | Rôle |
|---|---|
| `main` | Production. Protégée. Chaque push déclenche CI puis déploiement Firebase Hosting (live). |
| `develop` | Intégration (optionnelle). La CI tourne à chaque push. |
| `feature/<sujet>` | Développement d'une fonctionnalité : `feature/authentication`, `feature/rides`, `feature/payments`, `feature/admin`… |
| `fix/<sujet>` | Correction ciblée (facultatif). |

Flux : `feature/*` → PR vers `develop` (ou directement `main` pour un petit correctif) → PR `develop` → `main` quand l'ensemble est stable.

## 4. Conventions de commit

Format : `<type>: <description à l'impératif, en anglais ou en français, explicite>`

| Type | Usage | Exemple |
|---|---|---|
| `feat:` | nouvelle fonctionnalité | `feat: add ride creation flow` |
| `fix:` | correction de bug | `fix: prevent overbooking` |
| `ui:` | interface / style sans logique métier | `ui: improve mobile ride cards` |
| `docs:` | documentation | `docs: document firestore rules` |
| `chore:` | outillage, dépendances, config | `chore: bump firebase to 12.x` |
| `test:` | ajout / correction de tests | `test: cover last seat race condition` |
| `refactor:`, `ci:`, `perf:` | si utile | `ci: add rules tests job` |

À proscrire : `update`, `modif`, `test`, `final`, `wip`.

## 5. Avant chaque push (§55)

```powershell
npm run lint
npm run typecheck
npm test
npm run test:rules     # nécessite Java 21
npm run build
git diff --cached --name-only   # aucun secret
```
Ne jamais pousser un `main` cassé : la CI le bloquerait de toute façon via la protection de branche.

## 6. Protection de `main`

GitHub > *Settings* > *Branches* (ou *Rules* > *Rulesets*) > règle sur `main` :

- *Require a pull request before merging* (0 ou 1 approbation selon l'équipe ; le propriétaire peut contourner si seul développeur).
- *Require status checks to pass* : cocher **`CI / Lint, typecheck, tests, build`** et **`CI / Tests des Security Rules (émulateur)`** (apparaissent après un premier run).
- *Require branches to be up to date before merging*.
- *Block force pushes* et *Restrict deletions*.
- *Require linear history* (recommandé).

## 7. Secrets et variables GitHub

Voir la liste complète dans [DEPLOIEMENT.md](./DEPLOIEMENT.md#secrets-et-variables-github). Résumé : les secrets de dépôt `FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_PROD` (déploiement) et `FIREBASE_SERVICE_ACCOUNT_MJS_MOVE_DEV` (previews) et les variables `VITE_FIREBASE_*` + `FIREBASE_PROJECT_ID`.

## 8. Tags et versions

Version dans `package.json` (SemVer) et `CHANGELOG.md`. Release : `git tag -a v0.1.0 -m "v0.1.0"` puis `git push origin v0.1.0` (ou `gh release create v0.1.0 --notes-file CHANGELOG.md`).

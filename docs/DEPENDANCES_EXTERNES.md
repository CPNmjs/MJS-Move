# Dépendances externes (§60)

Principe : **le fonctionnement essentiel ne dépend d'aucun service payant**. Chaque service est évalué selon le coût, les quotas, la pérennité, la possibilité de remplacement et la maintenance.

## Synthèse

| Service | Usage | Coût | Clé | Criticité | Repli si indisponible |
|---|---|---|---|---|---|
| Firebase Auth / Firestore / Hosting | Comptes, données, hébergement | Gratuit (Spark) | Config Web publique | **Critique** | Aucun en direct (voir §1) |
| IGN Géoplateforme — géocodage | Autocomplétion d'adresses **en France** | Gratuit | Aucune | Élevée (onboarding, création de trajet) | swisstopo répond seul ; si les deux échouent : `INVALID_ADDRESS`, ressaisie plus tard |
| swisstopo SearchServer (`api3.geo.admin.ch`) | Autocomplétion d'adresses **en Suisse** | Gratuit | Aucune | Élevée (domiciles / destinations en Suisse) | IGN répond seul ; si les deux échouent : `INVALID_ADDRESS` |
| IGN Géoplateforme — itinéraire | Distance routière à la création du trajet (France) | Gratuit | Aucune | Moyenne | OSRM public, puis vol d'oiseau × 1,3 |
| OSRM public (`router.project-osrm.org`) | Distance routière de secours, **trajets transfrontaliers / en Suisse** | Gratuit | Aucune | Moyenne (frontaliers) | Vol d'oiseau × 1,3 (`ESTIMATED`) |
| GitHub (Pro) + Actions | Code source, CI/CD | Inclus dans l'abonnement existant (dépôt privé : 3 000 min Actions/mois en Pro) | PAT/SSH/gh | Non bloquant pour les utilisateurs | Déploiement manuel `firebase deploy` |
| npm (registre) | Dépendances de build | Gratuit | — | Build uniquement | `package-lock.json` + cache |

## 1. Firebase (Google)

- **Coût** : plan Spark gratuit, sans carte bancaire ; dépassement de quota = refus temporaire, jamais de facture. Estimations détaillées dans [FIREBASE.md](./FIREBASE.md#3-quotas-spark-vs-usage-estimé-200-utilisateurs) : ~16 % du quota de lectures en usage nominal.
- **Quotas** : 50 000 lectures / 20 000 écritures par jour, 1 Gio stocké, Hosting 10 Go + 360 Mo/jour.
- **Pérennité** : service majeur de Google, SDK maintenu (v12). Risque : évolution des conditions du plan gratuit.
- **Remplacement** : la couche `src/services/` isole complètement Firebase de l'UI (interfaces `src/services/contracts.ts`). Une migration (Supabase, Appwrite, PocketBase…) consiste à réimplémenter ces services et à porter les rules ; le domaine (`src/domain/`) et l'UI ne changent pas.
- **Maintenance** : mettre à jour `firebase` et `firebase-tools` deux fois par an ; surveiller les e-mails de dépréciation Firebase.

## 2. Géocodage France + Suisse

`geoService.searchAddress` (`src/services/geo.ts`) interroge **en parallèle** l'IGN (France) et swisstopo (Suisse), chacun avec un timeout de 6 s et l'`AbortSignal` de l'appelant (debounce côté UI). Les résultats sont fusionnés et dédoublonnés (libellé normalisé ou position à ~10 m près), 8 au maximum. La Suisse passe en premier si la saisie contient un NPA à 4 chiffres ou un nom de canton/pays, sinon la France.

Gestion d'erreur : si une source est indisponible, l'autre suffit. Si les deux échouent, ou si l'une échoue et l'autre ne renvoie rien, le service lève `AppError('INVALID_ADDRESS')`.

### 2.1 IGN Géoplateforme — France

- **Endpoint** : `https://data.geopf.fr/geocodage/search?q=…&index=address&limit=…` (successeur de `api-adresse.data.gouv.fr`, format GeoJSON, données Base Adresse Nationale).
- **Coût** : gratuit, sans clé, service public (IGN, licence Etalab 2.0).
- **Quotas** : limite de débit par IP de l'ordre de **50 requêtes/s**, très au-delà du besoin.
- **Couverture** : France uniquement.
- **Pérennité** : bonne (infrastructure nationale). L'ancienne API a déjà changé d'URL : l'URL est centralisée dans `src/services/geo.ts`.

### 2.2 swisstopo SearchServer — Suisse

- **Endpoint** : `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=…&type=locations&origins=address&sr=4326`.
- **Coût** : gratuit, sans clé (API publique de la Confédération, geo.admin.ch). Respecter les conditions d'utilisation publiées sur <https://www.geo.admin.ch> : usage raisonnable, mention de la source si les données sont affichées.
- **Quotas** : pas de quota publié pour un usage modéré ; notre volume (quelques dizaines de recherches par jour) est négligeable.
- **Couverture** : adresses suisses (registre officiel des adresses). Les libellés sont nettoyés des balises `<b>` et des entités HTML ; `postcode` = NPA, `city` = localité.
- **Pérennité** : bonne (service fédéral, API v3 stable depuis des années).

### 2.3 Remplacement

Nominatim (OSM, 1 req/s), Photon (Komoot) ; tous gratuits. L'interface `GeoService.searchAddress` ne change pas.

Si une politique CSP est ajoutée un jour (aucune aujourd'hui dans `firebase.json` ni `index.html`), `connect-src` doit inclure `https://data.geopf.fr https://api3.geo.admin.ch https://router.project-osrm.org`.

## 3. IGN Géoplateforme — itinéraire

- **Endpoint** : `https://data.geopf.fr/navigation/itineraire` (ressource `bdtopo-osrm`, profil voiture, résultat en km).
- **Coût / clé** : gratuit, sans clé.
- **Usage** : **une seule requête par création de trajet** (la distance est stockée dans le snapshot et jamais recalculée à l'affichage) → quelques dizaines d'appels par jour au plus.
- **Limite** : réseau routier **français uniquement**. Constaté : un point situé en Suisse (Genève) est « aimanté » sur la frontière (distance fausse). `geoService.roadDistanceKm` détecte cet aimantage (> 500 m entre le point demandé et le point routé) et bascule alors sur OSRM, qui couvre la Suisse.

## 4. OSRM public

- **Endpoint** : `https://router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}?overview=false`.
- **Rôle** : repli quand l'IGN échoue, et **chemin normal pour les trajets en Suisse ou transfrontaliers** (France ↔ Suisse), que l'IGN ne sait pas router.
- **Coût** : gratuit ; serveur de démonstration communautaire **sans SLA**, politique d'usage « raisonnable » (≈ 1 req/s). Acceptable : une seule requête par création de trajet.
- **Risque** : pour les frontaliers, la précision de la distance dépend de ce service. S'il est indisponible, la distance est estimée (vol d'oiseau × 1,3, marquée « Estimée »). Si cela devient fréquent, passer à OpenRouteService (clé gratuite).
- **Remplacement** : OpenRouteService (clé gratuite, 2 000 req/jour), GraphHopper (clé gratuite), ou instance OSRM auto-hébergée (exclue par la philosophie sans serveur).

## 5. Repli final : vol d'oiseau × 1,3

Si aucune API de routage ne répond, la distance est estimée par haversine × 1,3 et le snapshot est marqué `distanceSource: 'ESTIMATED'` (l'UI peut l'indiquer). L'application **reste fonctionnelle** même sans aucun service de routage.

## 6. Polices, icônes, cartes

- Typographie : Inter / police système, servie localement ou système — pas de dépendance réseau obligatoire.
- Pas de fond de carte en V1 (une carte OSM/IGN pourrait être ajoutée plus tard : tuiles IGN Géoplateforme gratuites).

## 7. Points de vigilance

| Risque | Impact | Mesure |
|---|---|---|
| Changement d'URL d'une API IGN ou swisstopo | Recherche d'adresse partielle (l'autre pays continue de fonctionner) | URLs centralisées dans `src/services/geo.ts`, test manuel FR + CH après chaque release |
| Quota Spark dépassé | Lectures refusées jusqu'à ~9 h (Paris) | Pagination, cache, suivi console ; passage Blaze possible |
| OSRM démo indisponible | Distances estimées pour les trajets suisses / transfrontaliers | Repli automatique `ESTIMATED` ; OpenRouteService en remplacement si nécessaire |
| Script de seed | `scripts/seed-settings.mjs --mjs-address` ne géocode que via l'IGN (France) | Pour une adresse MJS en Suisse, passer les coordonnées : `--mjs-label/--mjs-city/--mjs-postcode/--mjs-lat/--mjs-lng`, ou corriger l'adresse ensuite dans *Administration › Paramètres* (qui utilise IGN + swisstopo) |

# Changelog

Toutes les évolutions notables de MJS Move sont consignées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) ; versionnement [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté
- Géocodage des adresses suisses (swisstopo SearchServer) en parallèle de l'IGN ; routage OSRM pour les trajets suisses / transfrontaliers.
- Validation des inscriptions par un administrateur (comptes créés inactifs, écran d'attente, section « Comptes en attente ») ; premier admin bootstrapé par `scripts/promote-admin.mjs`.
- Procédure de sauvegarde manuelle (Spark) et option Blaze documentées.
- Plafond anti-fraude du parking annuel : `appSettings.maxAnnualParkingCostCents` (défaut seed 2’400 CHF/an, `null` = aucun plafond), réglable dans *Administration › Paramètres tarifaires* (interrupteur « Aucun plafond », aperçu du calcul) ; le snapshot des nouveaux trajets retient `min(parking déclaré, plafond)` et indique `parkingCapApplied` (mention « Parking plafonné à X CHF/an (règle MJS) » dans le résumé et le détail du coût) ; rappel du plafond et avertissement non bloquant dans le profil véhicule ; contrôle par les Security Rules à la publication ; audit de l'ancien et du nouveau plafond. Seed : options `--max-parking <CHF>` et `--set-max-parking <CHF>` (mise à jour du seul plafond sur un projet existant).

### Modifié
- Devise CHF, arrondi 5 centimes : montants affichés en francs suisses (`formatMoney` → « 4.16 CHF », rendu Intl `fr-CH`), nouvelle règle d'arrondi `FIVE_CENTS` (0.05 CHF, demi vers le haut) proposée dans *Administration › Paramètres* et acceptée par les Security Rules ; arrondi par défaut du seed = `FIVE_CENTS` ; fuseau applicatif `Europe/Zurich` (mêmes règles horaires que Paris) ; icône `euro` remplacée par `coins`. Adresse MJS par défaut : Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates (seed en coordonnées).
- `npm run test:rules` lance les émulateurs Firestore **et** Auth (le test d'intégration des services est désormais exécuté en CI).
- Projets Firebase réels : `mjs-move-dev` et `mjs-move-prod` (Firestore `europe-west6`).

### Corrigé
- Saisie d'adresse : la liste de suggestions n'est plus recouverte par les boutons « Retour » / « Continuer ».
- Mobile : barre de menu immobile en bas de l'écran (seul le contenu défile) ; elle s'efface pendant la saisie au clavier et revient à sa fermeture.
- Correctif : participation calculée depuis le point de RDV convenu (coefficient de distance recalculé à l'acceptation d'un point de rendez-vous, `Booking.coefficientBasis`).

### Sécurité
- Compteurs du trajet : le conducteur ne peut plus modifier `seatsTaken` / `pendingCount` sans décider dans le même batch de la réservation citée par `rides.lastDecisionId` (empêchait de faire payer le coût total à un seul passager en baissant `seatsTaken` avant la clôture).
- Snapshot vérifié à la publication : prix du carburant = paramètres admin, coût carburant = distance × consommation × prix (± 1 c), consommation ≤ 30 L/100 km, péage ≤ 100 CHF et nul si exclu, parking nul si exclu, distance routière ≤ 3 × vol d'oiseau + 20 km. Péage non modifiable dès qu'un passager est confirmé.
- Domicile : changement horodaté (`users.homeAddressUpdatedAt`), réservation basée sur le domicile possible 24 h après ; un domicile renseigné ne peut plus être effacé (empêchait un faux domicile près de MJS pour obtenir un coefficient 0).
- Une place confirmée ne peut plus être annulée par le passager après l'heure de départ (échappait au paiement).
- Sécurité : montants de clôture vérifiés par les règles (chaque paiement = coût figé × coefficient ÷ passagers confirmés, à un pas d'arrondi près ; parts `finalShares` bornées).

## [0.1.0] — 2026-10-07

Première version de travail (socle V1).

### Ajouté
- Socle PWA Vite + React 19 + TypeScript strict + React Router + Tailwind CSS v4 + `vite-plugin-pwa`, identité visuelle MJS.
- Modèle de données partagé (`src/domain/types.ts`) et contrats de services (`src/services/contracts.ts`).
- Module métier pur `src/domain/pricing` (carburant, parking, coût trajet, coefficient de distance, parts passagers, arrondis, snapshot), `geo`, `recurrence`, `format`, avec tests unitaires.
- Services Firebase (Auth email/mot de passe, Firestore) et géolocalisation (IGN Géoplateforme, repli OSRM puis vol d'oiseau × 1,3).
- Security Rules Firestore, index, tests des règles sur émulateur.
- Scripts d'administration : initialisation des paramètres globaux, promotion du premier administrateur.
- CI GitHub Actions (lint, typecheck, tests, tests des règles, build) et déploiement automatique sur Firebase Hosting depuis `main` ; canal de preview optionnel sur PR.
- Documentation : README, architecture, installation, déploiement, Firebase, GitHub, modèle de données, sécurité Firestore, dépendances externes.

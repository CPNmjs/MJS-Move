#!/usr/bin/env node
/**
 * Initialise le document `appSettings/global` avec les valeurs initiales du cahier des charges (§12, §21).
 * C'est le SEUL endroit où ces valeurs existent : l'application ne les code jamais en dur.
 *
 * Prérequis (projet réel) :
 *   - un compte de service Firebase (console > Paramètres du projet > Comptes de service > Générer une clé),
 *     enregistré HORS du dépôt Git, ex. C:\secrets\mjs-move-dev-sa.json ;
 *   - $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secrets\mjs-move-dev-sa.json"
 *
 * Usage :
 *   Site MJS (Plan-les-Ouates, Genève) — RECOMMANDÉ, en coordonnées (swisstopo ne référence pas le n° 11) :
 *   node scripts/seed-settings.mjs --project mjs-move-dev --mjs-label "Chemin du Pré-Fleuri 11, 1228 Plan-les-Ouates" \
 *        --mjs-city "Plan-les-Ouates" --mjs-postcode "1228" --mjs-lat 46.16647 --mjs-lng 6.10758
 *   Variante géocodée (adresses FRANCE uniquement, API IGN) :
 *   node scripts/seed-settings.mjs --project mjs-move-dev --mjs-address "<adresse postale>"
 *   Options : --force (écrase un document existant), --dry-run (affiche sans écrire),
 *             --max-parking <CHF> (plafond anti-fraude du parking annuel, défaut 2400 ; "none" = aucun plafond).
 *
 *   Projet DÉJÀ initialisé — mettre à jour UNIQUEMENT le plafond du parking (merge, rien d'autre n'est touché) :
 *   node scripts/seed-settings.mjs --project mjs-move-dev --set-max-parking 2400     (ou "none" pour le retirer)
 *   (--mjs-* inutiles dans ce mode ; --dry-run accepté.)
 *
 * Émulateur local : définir $env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080" et --project demo-mjs-move
 * (aucune clé nécessaire).
 *
 * --mjs-address géocode l'adresse via l'API Géoplateforme IGN (France uniquement, premier résultat) ; vérifier le
 * résultat affiché. Pour une adresse suisse, utiliser --mjs-label/--mjs-lat/--mjs-lng.
 * Devise : francs suisses (CHF), montants en centimes ; arrondi par défaut aux 5 centimes (FIVE_CENTS).
 * L'adresse MJS reste ensuite modifiable dans Administration > Paramètres.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[key] = true;
    else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

async function geocode(q) {
  const url = `https://data.geopf.fr/geocodage/search?${new URLSearchParams({ q, index: 'address', limit: '1' })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Géocodage IGN : HTTP ${res.status}`);
  const json = await res.json();
  const f = json.features?.[0];
  if (!f) throw new Error(`Adresse introuvable : ${q}`);
  const [lng, lat] = f.geometry.coordinates;
  return { label: f.properties.label, city: f.properties.city ?? '', postcode: f.properties.postcode ?? '', location: { lat, lng } };
}

/** Plafond par défaut du parking annuel : 2'400 CHF/an. */
const DEFAULT_MAX_PARKING_CENTS = 240_000;

/** "2400" / "2400.50" (CHF) → centimes entiers ; "none" / "null" / "aucun" → null (pas de plafond). */
function parseMaxParking(value, flag) {
  if (value === true || value === undefined) throw new Error(`${flag} attend un montant en CHF (ex. 2400) ou "none".`);
  const v = String(value).trim().toLowerCase();
  if (['none', 'null', 'aucun'].includes(v)) return null;
  const chf = Number(v.replace(/['’\s]/g, '').replace(',', '.'));
  if (!Number.isFinite(chf) || chf < 0 || chf > 1_000_000) {
    throw new Error(`${flag} : montant invalide « ${value} » (CHF ≥ 0, ex. 2400).`);
  }
  return Math.round(chf * 100);
}

function initDb(projectId) {
  const app = initializeApp(
    process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: applicationDefault() },
  );
  return getFirestore(app);
}

/** --set-max-parking : met à jour UNIQUEMENT le plafond (merge) d'un projet déjà initialisé. */
async function setMaxParkingOnly(projectId, args) {
  const cap = parseMaxParking(args['set-max-parking'], '--set-max-parking');
  console.log(`Projet : ${projectId}${process.env.FIRESTORE_EMULATOR_HOST ? ` (émulateur ${process.env.FIRESTORE_EMULATOR_HOST})` : ''}`);
  console.log(`appSettings/global.maxAnnualParkingCostCents ← ${cap === null ? 'null (aucun plafond)' : `${cap} (${(cap / 100).toFixed(2)} CHF/an)`}`);
  if (args['dry-run']) return;
  const db = initDb(projectId);
  const ref = db.doc('appSettings/global');
  const existing = await ref.get();
  if (!existing.exists) {
    throw new Error("appSettings/global n'existe pas : initialiser d'abord le projet (sans --set-max-parking).");
  }
  const previous = existing.get('maxAnnualParkingCostCents') ?? null;
  await ref.set(
    { maxAnnualParkingCostCents: cap, updatedAt: FieldValue.serverTimestamp(), updatedBy: 'seed-script' },
    { merge: true },
  );
  // Trace d'audit (même format que l'application : SETTINGS_UPDATED avec l'ancien et le nouveau plafond).
  await db.collection('auditLogs').add({
    action: 'SETTINGS_UPDATED',
    actorId: 'admin-script',
    targetId: 'global',
    details: { maxAnnualParkingCostCents: cap, previousMaxAnnualParkingCostCents: previous },
    createdAt: FieldValue.serverTimestamp(),
  });
  console.log(`Plafond mis à jour (ancien : ${previous === null ? 'aucun' : previous}).`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = args.project;
  if (!projectId || projectId === true) {
    throw new Error('Paramètre --project obligatoire (ex. mjs-move-dev, mjs-move, demo-mjs-move).');
  }

  if (args['set-max-parking'] !== undefined) {
    await setMaxParkingOnly(projectId, args);
    return;
  }

  const maxAnnualParkingCostCents =
    args['max-parking'] !== undefined ? parseMaxParking(args['max-parking'], '--max-parking') : DEFAULT_MAX_PARKING_CENTS;

  let mjsAddress;
  if (typeof args['mjs-address'] === 'string') {
    mjsAddress = await geocode(args['mjs-address']);
  } else if (typeof args['mjs-label'] === 'string' && args['mjs-lat'] && args['mjs-lng']) {
    mjsAddress = {
      label: args['mjs-label'],
      city: typeof args['mjs-city'] === 'string' ? args['mjs-city'] : '',
      postcode: typeof args['mjs-postcode'] === 'string' ? args['mjs-postcode'] : '',
      location: { lat: Number(args['mjs-lat']), lng: Number(args['mjs-lng']) },
    };
  } else {
    throw new Error("Adresse MJS requise : --mjs-address \"...\" ou --mjs-label/--mjs-city/--mjs-postcode/--mjs-lat/--mjs-lng.");
  }
  if (!Number.isFinite(mjsAddress.location.lat) || !Number.isFinite(mjsAddress.location.lng)) {
    throw new Error('Coordonnées MJS invalides.');
  }

  // Valeurs initiales §12 / §21 — uniquement ici.
  const settings = {
    mjsAddress,
    fuelPricePerLiterCents: 200, // 2.00 CHF/L
    weeksPerYear: 52,
    daysPerWeek: 5,
    vacationWeeks: 6,
    extraDaysOff: 2,
    workingDaysMode: 'COMPUTED', // 52×5 − (6×5+2) = 228
    workingDaysManual: 228,
    rounding: 'FIVE_CENTS', // arrondi suisse aux 0.05 CHF
    includeParking: true,
    includeToll: true,
    maxAnnualParkingCostCents, // plafond anti-fraude du parking annuel (défaut 2'400 CHF/an ; null = aucun)
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: 'seed-script',
  };

  console.log(`Projet : ${projectId}${process.env.FIRESTORE_EMULATOR_HOST ? ` (émulateur ${process.env.FIRESTORE_EMULATOR_HOST})` : ''}`);
  console.log('appSettings/global :', JSON.stringify({ ...settings, updatedAt: '<serverTimestamp>' }, null, 2));
  if (args['dry-run']) return;

  const db = initDb(projectId);
  const ref = db.doc('appSettings/global');
  const existing = await ref.get();
  if (existing.exists && !args.force) {
    console.log(
      'appSettings/global existe déjà : rien à faire (utiliser --force pour écraser, ou --set-max-parking <CHF> pour ne régler que le plafond du parking).',
    );
    return;
  }
  await ref.set(settings);
  console.log('appSettings/global initialisé.');
}

main().catch((err) => {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
});

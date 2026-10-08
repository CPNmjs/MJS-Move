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
 *   node scripts/seed-settings.mjs --project mjs-move-dev --mjs-address "<adresse postale MJS>"
 *   node scripts/seed-settings.mjs --project mjs-move-dev --mjs-label "MJS, ..." --mjs-city "..." \
 *        --mjs-postcode "..." --mjs-lat 46.2 --mjs-lng 6.1
 *   Options : --force (écrase un document existant), --dry-run (affiche sans écrire).
 *
 * Émulateur local : définir $env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080" et --project demo-mjs-move
 * (aucune clé nécessaire).
 *
 * --mjs-address géocode l'adresse via l'API Géoplateforme IGN (premier résultat) ; vérifier le résultat affiché.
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = args.project;
  if (!projectId || projectId === true) {
    throw new Error('Paramètre --project obligatoire (ex. mjs-move-dev, mjs-move, demo-mjs-move).');
  }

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
    fuelPricePerLiterCents: 200, // 2,00 €/L
    weeksPerYear: 52,
    daysPerWeek: 5,
    vacationWeeks: 6,
    extraDaysOff: 2,
    workingDaysMode: 'COMPUTED', // 52×5 − (6×5+2) = 228
    workingDaysManual: 228,
    rounding: 'CENT',
    includeParking: true,
    includeToll: true,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: 'seed-script',
  };

  console.log(`Projet : ${projectId}${process.env.FIRESTORE_EMULATOR_HOST ? ` (émulateur ${process.env.FIRESTORE_EMULATOR_HOST})` : ''}`);
  console.log('appSettings/global :', JSON.stringify({ ...settings, updatedAt: '<serverTimestamp>' }, null, 2));
  if (args['dry-run']) return;

  const app = initializeApp(
    process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { projectId, credential: applicationDefault() },
  );
  const db = getFirestore(app);
  const ref = db.doc('appSettings/global');
  const existing = await ref.get();
  if (existing.exists && !args.force) {
    console.log('appSettings/global existe déjà : rien à faire (utiliser --force pour écraser).');
    return;
  }
  await ref.set(settings);
  console.log('appSettings/global initialisé.');
}

main().catch((err) => {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
});

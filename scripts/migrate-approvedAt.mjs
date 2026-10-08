#!/usr/bin/env node
/**
 * Migration ponctuelle : ajoute le champ `approvedAt` aux documents `users/{uid}` qui ne l'ont pas
 * (comptes créés avant l'introduction de « en attente » vs « désactivé »).
 *   - compte ACTIF sans approvedAt   → approvedAt = createdAt (ou maintenant si createdAt absent)
 *   - compte INACTIF sans approvedAt → approvedAt = null (reste « en attente de validation »)
 * Les documents ayant déjà le champ (même null) ne sont pas touchés. Idempotent.
 *
 * Nécessaire car la requête Firestore `where('approvedAt', '==', null)` ne renvoie pas les documents
 * dont le champ est ABSENT : sans migration, les anciens comptes en attente n'apparaîtraient plus.
 * Note : un compte désactivé avant la migration (inactif, sans approvedAt) redevient « en attente » ;
 * le vérifier dans Administration > Utilisateurs si besoin.
 *
 * Usage :
 *   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secrets\mjs-move-sa.json"   # clé HORS Git
 *   node scripts/migrate-approvedAt.mjs --project mjs-move-dev --dry-run  # affiche sans écrire
 *   node scripts/migrate-approvedAt.mjs --project mjs-move-dev
 * Émulateur : $env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080" puis --project demo-mjs-move.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) args[a.slice(2)] = true;
    else {
      args[a.slice(2)] = next;
      i++;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = args.project;
  if (typeof projectId !== 'string') {
    throw new Error('Usage : node scripts/migrate-approvedAt.mjs --project <id> [--dry-run]');
  }
  const dryRun = !!args['dry-run'];
  const emulated = !!process.env.FIRESTORE_EMULATOR_HOST;
  const app = initializeApp(emulated ? { projectId } : { projectId, credential: applicationDefault() });
  const db = getFirestore(app);

  const snap = await db.collection('users').get();
  let approved = 0;
  let pending = 0;
  let untouched = 0;
  let batch = db.batch();
  let ops = 0;
  for (const doc of snap.docs) {
    const d = doc.data();
    if (Object.prototype.hasOwnProperty.call(d, 'approvedAt')) {
      untouched++;
      continue;
    }
    const value = d.active === true ? (d.createdAt ?? FieldValue.serverTimestamp()) : null;
    if (d.active === true) approved++;
    else pending++;
    console.log(`${dryRun ? '[dry-run] ' : ''}users/${doc.id} (${d.email ?? '?'}) active=${d.active === true} → approvedAt=${value === null ? 'null' : 'createdAt'}`);
    if (!dryRun) {
      batch.update(doc.ref, { approvedAt: value });
      if (++ops === 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
  }
  if (!dryRun && ops > 0) await batch.commit();
  console.log(
    `${dryRun ? '[dry-run] ' : ''}${projectId} : ${approved} validé(s) (approvedAt=createdAt), ${pending} en attente (approvedAt=null), ${untouched} déjà migré(s).`,
  );
}

main().catch((err) => {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
});

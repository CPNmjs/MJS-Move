#!/usr/bin/env node
/**
 * Promotion d'un compte en ADMIN actif (ou rétrogradation) — à utiliser pour le PREMIER administrateur
 * (bootstrap : les inscriptions sont créées inactives et doivent être validées par un ADMIN).
 * Les suivants peuvent être nommés depuis l'interface (Administration > Utilisateurs).
 *
 * Procédure :
 *   1. La personne crée son compte normalement dans l'application (inscription email / mot de passe).
 *   2. Générer une clé de compte de service (console Firebase > Paramètres du projet > Comptes de service),
 *      l'enregistrer HORS du dépôt Git (ex. C:\secrets\mjs-move-sa.json), puis :
 *        $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secrets\mjs-move-sa.json"
 *   3. node scripts/promote-admin.mjs --project mjs-move-dev --email prenom.nom@mjsuisse.ch
 *      (option --demote pour repasser USER). La personne se reconnecte / recharge l'app.
 *   4. Supprimer la clé locale si elle n'est plus utile (ou la révoquer dans la console).
 *
 * Alternative sans script : console Firebase > Firestore > users/{uid} > champ `role` = "ADMIN"
 * (l'uid se lit dans Authentication > Utilisateurs).
 *
 * Émulateur : $env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"; $env:FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
 *             puis --project demo-mjs-move.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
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
  const email = args.email;
  if (typeof projectId !== 'string' || typeof email !== 'string') {
    throw new Error('Usage : node scripts/promote-admin.mjs --project <id> --email <email> [--demote]');
  }
  const role = args.demote ? 'USER' : 'ADMIN';
  const emulated = !!process.env.FIRESTORE_EMULATOR_HOST;
  const app = initializeApp(emulated ? { projectId } : { projectId, credential: applicationDefault() });

  const user = await getAuth(app).getUserByEmail(email);
  const db = getFirestore(app);
  const ref = db.doc(`users/${user.uid}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new Error(`Document users/${user.uid} introuvable : la personne doit d'abord terminer son inscription dans l'app.`);
  }
  // Bootstrap : les inscriptions naissent inactives (validation ADMIN) ; le premier ADMIN est donc
  // aussi activé ici (users + publicProfiles), sinon personne ne pourrait valider les comptes.
  // approvedAt : posé à la première validation seulement (jamais écrasé) — distingue « en attente » de « désactivé ».
  const patch = { role, active: true };
  if ((snap.get('approvedAt') ?? null) === null) patch.approvedAt = FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.update(ref, patch);
  batch.set(db.doc(`publicProfiles/${user.uid}`), { active: true }, { merge: true });
  batch.set(db.collection('auditLogs').doc(), {
    action: 'USER_UPDATED',
    actorId: 'admin-script',
    targetId: user.uid,
    details: { role, via: 'scripts/promote-admin.mjs' },
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  console.log(`${email} (${user.uid}) → role ${role} sur ${projectId}.`);
}

main().catch((err) => {
  console.error(`Erreur : ${err.message}`);
  process.exit(1);
});

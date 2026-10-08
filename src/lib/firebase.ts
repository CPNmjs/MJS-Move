/**
 * Initialisation Firebase (Auth + Firestore). Seuls les services (`src/services/**`) importent ce module ;
 * l'UI passe exclusivement par `@/services`.
 *
 * - Configuration lue depuis `import.meta.env.VITE_FIREBASE_*` (voir `.env.example`).
 * - Firestore avec cache persistant IndexedDB multi-onglets (lecture hors ligne, moins de lectures facturées).
 * - `VITE_USE_EMULATORS=true` → émulateurs locaux (Auth 9099, Firestore 8080), projet `demo-mjs-move`.
 */
import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = import.meta.env;

export const useEmulators = env.VITE_USE_EMULATORS === 'true';
const emulatorHost = env.VITE_EMULATOR_HOST || '127.0.0.1';

function buildConfig(): FirebaseOptions {
  if (useEmulators) {
    return {
      apiKey: env.VITE_FIREBASE_API_KEY || 'demo-api-key',
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'demo-mjs-move.firebaseapp.com',
      projectId: env.VITE_FIREBASE_PROJECT_ID || 'demo-mjs-move',
      appId: env.VITE_FIREBASE_APP_ID || 'demo-app-id',
    };
  }
  const config: FirebaseOptions = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  };
  if (!config.apiKey || !config.projectId || !config.appId) {
    throw new Error(
      'Configuration Firebase absente : renseignez les variables VITE_FIREBASE_* dans .env.local ' +
        '(voir .env.example) ou activez VITE_USE_EMULATORS=true.',
    );
  }
  return config;
}

function createFirestore(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(app, {
      localCache:
        typeof indexedDB === 'undefined'
          ? memoryLocalCache()
          : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
  } catch {
    // Déjà initialisé (HMR) : on réutilise l'instance existante.
    return getFirestore(app);
  }
}

const isFirstInit = getApps().length === 0;
export const app: FirebaseApp = isFirstInit ? initializeApp(buildConfig()) : getApp();
export const auth: Auth = getAuth(app);
export const db: Firestore = createFirestore(app);

if (useEmulators && isFirstInit) {
  connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, 8080);
}

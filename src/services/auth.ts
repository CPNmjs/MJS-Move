import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
} from 'firebase/auth';
import { onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { AppError, type AuthService } from './contracts';
import { COL, docRef, emptyVehicle, guard, initialsOf, toAppError, toUserPrivate } from './internal';

/** Vrai pendant l'écriture initiale des documents d'un nouveau compte (évite un faux "profil absent"). */
let signUpInProgress = false;

export const authService: AuthService = {
  onSession(cb) {
    let unsubUser: (() => void) | null = null;
    const stopUser = () => {
      unsubUser?.();
      unsubUser = null;
    };
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const clearRetry = () => {
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    };
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      stopUser();
      clearRetry();
      if (!fbUser) {
        cb(null);
        return;
      }
      // Juste après createUser/signIn, Firestore peut encore utiliser l'ancien jeton (déconnecté) :
      // le listener échoue en permission-denied. On réessaie quelques fois avant d'abandonner.
      const listen = (attempt: number) => {
        unsubUser = onSnapshot(
          docRef(COL.users, fbUser.uid),
          (snap) => {
            if (!snap.exists()) {
              if (signUpInProgress || snap.metadata.fromCache) return; // attendre l'écriture / le serveur
              console.error('[auth] Document users/%s absent : session fermée.', fbUser.uid);
              cb(null);
              void fbSignOut(auth);
              return;
            }
            // Compte en attente de validation (active=false) : émis tel quel, l'UI affiche l'écran d'attente.
            // Les Security Rules lui interdisent toute autre lecture que son propre profil.
            cb(toUserPrivate(snap));
          },
          (err) => {
            const code = (err as { code?: string }).code;
            if (code === 'permission-denied' && attempt < 4 && auth.currentUser?.uid === fbUser.uid) {
              retryTimer = setTimeout(() => {
                retryTimer = null;
                if (auth.currentUser?.uid === fbUser.uid) listen(attempt + 1);
              }, 400 * (attempt + 1));
              return;
            }
            console.error('[auth] Lecture du profil impossible', err);
            cb(null);
          },
        );
      };
      listen(0);
    });
    return () => {
      clearRetry();
      stopUser();
      unsubAuth();
    };
  },

  async signUp({ firstName, lastName, email, password }) {
    const fn = firstName.trim();
    const ln = lastName.trim();
    if (!fn || !ln) throw new AppError('NOT_ALLOWED', 'Prénom et nom sont obligatoires.');
    signUpInProgress = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const uid = cred.user.uid;
      const batch = writeBatch(db);
      batch.set(docRef(COL.users, uid), {
        firstName: fn,
        lastName: ln,
        email: cred.user.email ?? email.trim(),
        phone: null,
        homeAddress: null,
        role: 'USER',
        active: false, // validation par un ADMIN requise
        approvedAt: null, // posé par l'ADMIN à la première validation
        vehicle: emptyVehicle(),
        lastTollCents: null,
        createdAt: serverTimestamp(),
      });
      batch.set(docRef(COL.publicProfiles, uid), {
        firstName: fn,
        lastName: ln,
        initials: initialsOf(fn, ln),
        city: '',
        vehicleLabel: null,
        active: false,
      });
      await batch.commit();
    } catch (err) {
      throw toAppError(err);
    } finally {
      signUpInProgress = false;
    }
  },

  async signIn(email, password) {
    // Un compte inactif peut se connecter : onSession l'émet avec active=false (écran d'attente).
    await guard(() => signInWithEmailAndPassword(auth, email.trim(), password));
  },

  async signOut() {
    await guard(() => fbSignOut(auth));
  },

  async sendPasswordReset(email) {
    await guard(() => sendPasswordResetEmail(auth, email.trim()));
  },
};

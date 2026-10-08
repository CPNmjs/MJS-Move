import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { SplashScreen } from '@/ui';
import { PendingActivationScreen } from './PendingActivationScreen';
import { useSession } from './session';

/** Exige une session ; sinon redirige vers /login en mémorisant la page demandée (`state.from`). */
export function RequireAuth() {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <SplashScreen />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/**
 * Exige un compte actif (validé par un ADMIN). Sinon : écran « Compte en attente de validation ».
 * Placé après RequireAuth ; /onboarding reste accessible aux comptes inactifs (route hors de ce garde).
 */
export function RequireActive() {
  const { user } = useSession();
  if (user && user.active === false) return <PendingActivationScreen user={user} />;
  return <Outlet />;
}

/** Exige une adresse de domicile (onboarding terminé) ; sinon redirige vers /onboarding. */
export function RequireOnboarding() {
  const { user } = useSession();
  if (user && !user.homeAddress) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Réservé aux ADMIN ; sinon retour à l'accueil. */
export function RequireAdmin() {
  const { user } = useSession();
  if (!user || user.role !== 'ADMIN') return <Navigate to="/" replace />;
  return <Outlet />;
}

/** Pages invitées (login, inscription, reset) : un utilisateur connecté est renvoyé vers la page demandée ou l'accueil. */
export function GuestOnly() {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <SplashScreen />;
  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== '/login' ? from : '/'} replace />;
  }
  return <Outlet />;
}

/** Alias explicite demandé par la spec : AuthGate = RequireAuth. */
export const AuthGate = RequireAuth;

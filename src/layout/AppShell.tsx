import { Suspense, useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { plural } from '@/domain/format';
import { MjsEmblem, SkeletonList, Skeleton } from '@/ui';
import { BottomNavigation } from './BottomNavigation';
import { Sidebar } from './Sidebar';
import { usePendingRequests, usePendingUsers } from './usePendingRequests';

/** Squelette affiché pendant le chargement d'une page lazy. */
export function PageFallback() {
  return (
    <div className="animate-fade-in">
      <Skeleton className="mb-2 h-3 w-24" />
      <Skeleton className="mb-8 h-8 w-64" />
      <SkeletonList count={3} />
    </div>
  );
}

/**
 * Coquille de l'application connectée.
 * - Mobile/tablette : barre de marque compacte en haut + navigation basse fixe.
 * - Desktop (≥ lg) : sidebar fixe + zone de contenu large (max 1200 px) — les pages organisent leur grille.
 * Les pages sont rendues dans `<main id="main">` ; un lien d'évitement permet d'y sauter au clavier.
 */
export function AppShell() {
  const user = useCurrentUser();
  const pending = usePendingRequests(true);
  const pendingUsers = usePendingUsers(user.role === 'ADMIN');
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // Remonte en haut et déplace le focus vers le contenu à chaque navigation (lecteurs d'écran).
  useEffect(() => {
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-white"
      >
        Aller au contenu
      </a>

      <Sidebar user={user} pendingCount={pending} pendingUsersCount={pendingUsers} />

      {/* Barre de marque mobile */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/90 pt-safe backdrop-blur-xl lg:hidden">
        <div className="flex h-12 items-center justify-between px-[max(1rem,var(--safe-left))]">
          <Link to="/" className="flex items-center gap-2 rounded-md" aria-label="MJS Move — accueil">
            <MjsEmblem size={22} />
            <span className="font-display text-[0.95rem] font-semibold tracking-tight text-ink">
              MJS <span className="font-normal text-ink-soft">Move</span>
            </span>
          </Link>
          {user.role === 'ADMIN' && (
            <Link
              to={pendingUsers > 0 ? '/admin/users' : '/admin'}
              className="brand-caps inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.625rem] text-muted hover:text-ink"
            >
              Admin
              {pendingUsers > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-semibold normal-case tracking-normal text-white tabular">
                  {pendingUsers}
                  <span className="sr-only"> {plural(pendingUsers, 'compte', 'comptes')} en attente de validation</span>
                </span>
              )}
            </Link>
          )}
        </div>
      </header>

      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="px-[max(1rem,var(--safe-left))] pb-[calc(var(--bottom-nav-h)+var(--safe-bottom)+2rem)] pt-5 outline-none sm:px-6 lg:ml-68 lg:px-10 lg:pb-12 lg:pt-10"
      >
        <div className="mx-auto w-full max-w-[1200px]">
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      <BottomNavigation pendingCount={pending} />
    </div>
  );
}

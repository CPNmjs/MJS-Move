import { Suspense, useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useCurrentUser } from '@/app/session';
import { plural } from '@/domain/format';
import { ConversationsProvider } from '@/features/messages/ConversationsProvider';
import { useUnreadConversations } from '@/features/messages/conversationsContext';
import { cn, Icon, MjsEmblem, SkeletonList, Skeleton } from '@/ui';
import { BottomNavigation } from './BottomNavigation';
import { Sidebar } from './Sidebar';
import { useKeyboardOpen } from './useKeyboardOpen';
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
 * - Mobile/tablette : barre de marque en haut, navigation en bas, et seul `<main>` défile entre les deux. Le document
 *   lui-même ne défile pas : la navigation ne bouge donc jamais avec la page ni avec la barre d'adresse du navigateur.
 * - Desktop (≥ lg) : sidebar fixe + zone de contenu large (max 1200 px) — les pages organisent leur grille.
 * Les pages sont rendues dans `<main id="main">` ; un lien d'évitement permet d'y sauter au clavier.
 */
export function AppShell() {
  const user = useCurrentUser();
  // Un seul listener « boîte de réception » pour toute l'app (badges, accueil, /messages).
  return (
    <ConversationsProvider userId={user.id}>
      <AppShellFrame />
    </ConversationsProvider>
  );
}

function AppShellFrame() {
  const user = useCurrentUser();
  const pending = usePendingRequests(true);
  const pendingUsers = usePendingUsers(user.role === 'ADMIN');
  const unread = useUnreadConversations();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const keyboardOpen = useKeyboardOpen();
  // Fil de conversation sur mobile : plein écran (pas de nav basse, saisie collée en bas).
  const immersive = /^\/messages\/.+/.test(pathname);
  const messagesActive = pathname === '/messages' || pathname.startsWith('/messages/');

  // Remonte en haut et déplace le focus vers le contenu à chaque navigation (lecteurs d'écran).
  useEffect(() => {
    window.scrollTo({ top: 0 }); // desktop : défilement du document
    mainRef.current?.scrollTo({ top: 0 }); // mobile : défilement de <main>
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas lg:block lg:h-auto lg:min-h-dvh lg:overflow-visible">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-white"
      >
        Aller au contenu
      </a>

      <Sidebar user={user} pendingCount={pending} pendingUsersCount={pendingUsers} unreadCount={unread} />

      {/* Barre de marque mobile */}
      <header className="shrink-0 border-b border-line/70 bg-canvas pt-safe lg:hidden">
        <div className="flex h-12 items-center justify-between px-[max(1rem,var(--safe-left))]">
          <Link to="/" className="flex items-center gap-2 rounded-md" aria-label="MJS Move — accueil">
            <MjsEmblem size={22} />
            <span className="font-display text-[0.95rem] font-semibold tracking-tight text-ink">
              MJS <span className="font-normal text-ink-soft">Move</span>
            </span>
          </Link>
          <div className="flex items-center gap-1">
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
            <Link
              to="/messages"
              aria-current={messagesActive ? 'page' : undefined}
              title="Messages"
              className={cn(
                'relative -mr-2 inline-flex size-10 items-center justify-center rounded-[10px] transition-colors hover:bg-ink/[0.05]',
                messagesActive ? 'text-ink' : 'text-ink-soft',
              )}
            >
              <Icon name="mail" size={22} strokeWidth={messagesActive ? 2 : 1.75} />
              <span className="sr-only">Messages</span>
              {unread > 0 && (
                <span className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-semibold text-white ring-2 ring-canvas tabular">
                  {unread > 9 ? '9+' : unread}
                  <span className="sr-only"> {plural(unread, 'conversation non lue', 'conversations non lues')}</span>
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className={cn(
          // `relative` : contient les éléments absolus (listes, textes sr-only), sinon ils feraient défiler le document.
          'relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain lg:overflow-visible',
          'px-[max(1rem,var(--safe-left))] pt-5 outline-none sm:px-6 lg:ml-68 lg:px-10 lg:pb-12 lg:pt-10',
          immersive ? 'pb-0' : 'pb-8',
        )}
      >
        <div className="mx-auto w-full max-w-[1200px]">
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      {!immersive && !keyboardOpen && <BottomNavigation pendingCount={pending} />}
    </div>
  );
}

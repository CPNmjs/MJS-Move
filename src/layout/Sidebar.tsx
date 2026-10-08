import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authService } from '@/services';
import type { UserPrivate } from '@/domain/types';
import { plural } from '@/domain/format';
import { cn, ConfirmDialog, Icon, IconButton, MjsLogo, useToast, UserAvatar } from '@/ui';
import { ADMIN_NAV, DESKTOP_NAV, isActive, type NavItem } from './navigation';

export interface SidebarProps {
  user: UserPrivate;
  pendingCount?: number;
  /** Comptes en attente de validation (ADMIN) — badge sur « Utilisateurs ». */
  pendingUsersCount?: number;
  /** Conversations non lues — badge sur « Messages ». */
  unreadCount?: number;
}

function NavLinkItem({ item, active, badge, badgeLabel = ['demande en attente', 'demandes en attente'] }: { item: NavItem; active: boolean; badge?: number; badgeLabel?: [string, string] }) {
  if (item.primary) {
    return (
      <Link
        to={item.to}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'my-2 flex h-11 items-center gap-3 rounded-[12px] px-3 text-sm font-semibold text-white shadow-card transition-colors',
          active ? 'bg-ink-soft' : 'bg-ink hover:bg-ink-soft',
        )}
      >
        <Icon name={item.icon} size={19} strokeWidth={2} />
        {item.label}
      </Link>
    );
  }
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors',
        active ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:bg-ink/[0.04] hover:text-ink',
      )}
    >
      {active && <span className="absolute -left-3 top-2 bottom-2 w-0.5 rounded-full bg-brand" aria-hidden />}
      <Icon name={item.icon} size={19} className={active ? 'text-ink' : 'text-muted group-hover:text-ink'} />
      <span className="flex-1">{item.label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[0.6875rem] font-semibold text-white tabular">
          {badge}
          <span className="sr-only"> {plural(badge, badgeLabel[0], badgeLabel[1])}</span>
        </span>
      )}
    </Link>
  );
}

/** Barre latérale desktop (≥ lg) : logo, navigation, administration (ADMIN), carte utilisateur + déconnexion. */
export function Sidebar({ user, pendingCount = 0, pendingUsersCount = 0, unreadCount = 0 }: SidebarProps) {
  const { pathname } = useLocation();
  const toast = useToast();
  const [askLogout, setAskLogout] = useState(false);
  const fullName = `${user.firstName} ${user.lastName}`.trim();

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-68 flex-col border-r border-line bg-canvas lg:flex">
      <div className="px-6 pb-6 pt-7">
        <Link to="/" aria-label="MJS Move — accueil" className="inline-block rounded-md">
          <MjsLogo />
        </Link>
      </div>

      <nav aria-label="Navigation principale" className="flex-1 overflow-y-auto px-4">
        <ul className="space-y-0.5">
          {DESKTOP_NAV.map((item) => (
            <li key={item.to}>
              <NavLinkItem
                item={item}
                active={isActive(item, pathname)}
                badge={item.showPending ? pendingCount : item.showUnread ? unreadCount : undefined}
                badgeLabel={item.showUnread ? ['conversation non lue', 'conversations non lues'] : undefined}
              />
            </li>
          ))}
        </ul>

        {user.role === 'ADMIN' && (
          <div className="mt-7">
            <p className="brand-caps mb-2 flex items-center gap-2 px-3 text-[0.625rem] text-muted">
              <Icon name="shield" size={13} /> Administration
            </p>
            <ul className="space-y-0.5">
              {ADMIN_NAV.map((item) => (
                <li key={item.to}>
                  <NavLinkItem
                    item={item}
                    active={isActive(item, pathname)}
                    badge={item.to === '/admin/users' ? pendingUsersCount : undefined}
                    badgeLabel={['compte en attente de validation', 'comptes en attente de validation']}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      <div className="border-t border-line p-4">
        <div className="flex items-center gap-3 rounded-[12px] p-2">
          <Link to="/profile" className="flex min-w-0 flex-1 items-center gap-3 rounded-md">
            <UserAvatar name={fullName} size="md" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-ink">{fullName}</span>
              <span className="block truncate text-xs text-muted">{user.homeAddress?.city ?? user.email}</span>
            </span>
          </Link>
          <IconButton icon="logout" label="Se déconnecter" size="sm" onClick={() => setAskLogout(true)} />
        </div>
      </div>

      <ConfirmDialog
        open={askLogout}
        title="Se déconnecter ?"
        message="Vous devrez saisir à nouveau vos identifiants pour accéder à MJS Move."
        confirmLabel="Se déconnecter"
        tone="dark"
        onCancel={() => setAskLogout(false)}
        onConfirm={async () => {
          try {
            await authService.signOut();
            setAskLogout(false);
          } catch (e) {
            toast.error(e);
          }
        }}
      />
    </aside>
  );
}

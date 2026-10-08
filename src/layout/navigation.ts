import type { IconName } from '@/ui';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Préfixes de chemins qui rendent l'entrée active (en plus de `to`). */
  match?: string[];
  /** Entrée mise en avant (bouton Proposer). */
  primary?: boolean;
  /** Affiche le compteur de demandes en attente. */
  showPending?: boolean;
  /** Affiche le compteur de conversations non lues. */
  showUnread?: boolean;
}

/** Navigation basse mobile (§33) — 5 entrées. */
export const MOBILE_NAV: NavItem[] = [
  { to: '/', label: 'Accueil', icon: 'home' },
  { to: '/rides', label: 'Trajets', icon: 'search', match: ['/rides', '/my-rides'], showPending: true },
  { to: '/offer', label: 'Proposer', icon: 'plus', primary: true },
  { to: '/payments', label: 'Paiements', icon: 'wallet' },
  { to: '/profile', label: 'Profil', icon: 'user', match: ['/profile', '/admin'] },
];

/** Navigation latérale desktop (§34). */
export const DESKTOP_NAV: NavItem[] = [
  { to: '/', label: 'Accueil', icon: 'home' },
  { to: '/rides', label: 'Trouver un trajet', icon: 'search', match: ['/rides'] },
  { to: '/offer', label: 'Proposer un trajet', icon: 'plus', primary: true },
  { to: '/my-rides', label: 'Mes trajets', icon: 'car', match: ['/my-rides'], showPending: true },
  { to: '/messages', label: 'Messages', icon: 'mail', match: ['/messages'], showUnread: true },
  { to: '/payments', label: 'Paiements', icon: 'wallet' },
  { to: '/profile', label: 'Profil', icon: 'user' },
];

export const ADMIN_NAV: NavItem[] = [
  { to: '/admin', label: 'Tableau de bord', icon: 'chart' },
  { to: '/admin/users', label: 'Utilisateurs', icon: 'users', match: ['/admin/users'] },
  { to: '/admin/rides', label: 'Trajets', icon: 'route', match: ['/admin/rides'] },
  { to: '/admin/settings', label: 'Paramètres', icon: 'settings', match: ['/admin/settings'] },
  { to: '/admin/audit', label: 'Journal d’audit', icon: 'history', match: ['/admin/audit'] },
];

/** Une entrée est-elle active pour ce chemin ? (`/` et `/admin` en correspondance exacte.) */
export function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/' || item.to === '/admin') {
    return pathname === item.to;
  }
  const prefixes = item.match ?? [item.to];
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

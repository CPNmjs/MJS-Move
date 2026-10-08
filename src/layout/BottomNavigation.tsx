import { Link, useLocation } from 'react-router-dom';
import { plural } from '@/domain/format';
import { cn, haptic, Icon } from '@/ui';
import { isActive, MOBILE_NAV } from './navigation';

export interface BottomNavigationProps {
  /** Demandes en attente (badge sur « Trajets »). */
  pendingCount?: number;
}

/** Barre de navigation basse fixe (mobile/tablette < lg), safe area iPhone incluse. */
export function BottomNavigation({ pendingCount = 0 }: BottomNavigationProps) {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/92 pb-safe backdrop-blur-xl backdrop-saturate-150 lg:hidden"
    >
      <ul className="mx-auto grid h-[var(--bottom-nav-h)] max-w-xl grid-cols-5 px-[max(0.5rem,var(--safe-left))]">
        {MOBILE_NAV.map((item) => {
          const active = isActive(item, pathname);
          if (item.primary) {
            return (
              <li key={item.to} className="flex items-center justify-center">
                <Link
                  to={item.to}
                  onClick={() => haptic(8)}
                  aria-current={active ? 'page' : undefined}
                  className="group flex flex-col items-center gap-1"
                >
                  <span
                    className={cn(
                      'inline-flex size-12 items-center justify-center rounded-[15px] bg-ink text-white shadow-raised transition-transform duration-150 group-active:scale-95',
                      active && 'ring-2 ring-ink/25 ring-offset-2 ring-offset-surface',
                    )}
                  >
                    <Icon name={item.icon} size={24} strokeWidth={2} />
                  </span>
                  <span className="sr-only">{item.label}</span>
                </Link>
              </li>
            );
          }
          const badge = item.showPending && pendingCount > 0 ? pendingCount : 0;
          // Des demandes à traiter : l'onglet mène directement à « Mes trajets » où elles se gèrent.
          const target = badge > 0 ? '/my-rides' : item.to;
          return (
            <li key={item.to} className="flex">
              <Link
                to={target}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[0.6875rem] font-medium transition-colors active:bg-ink/5',
                  active ? 'text-ink' : 'text-muted',
                )}
              >
                <span className="relative">
                  <Icon name={item.icon} size={23} strokeWidth={active ? 2 : 1.75} />
                  {badge > 0 && (
                    <span className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-semibold text-white ring-2 ring-surface tabular">
                      {badge > 9 ? '9+' : badge}
                      <span className="sr-only"> {plural(badge, 'demande', 'demandes')} en attente</span>
                    </span>
                  )}
                </span>
                {item.label}
                <span className={cn('absolute top-0 h-0.5 w-6 rounded-full transition-colors', active ? 'bg-brand' : 'bg-transparent')} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

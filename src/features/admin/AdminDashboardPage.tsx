/** Administration — tableau de bord (§31). Uniquement des agrégats serveur (pas de lecture massive). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminService, CO2_KG_PER_KM, type AdminService } from '@/services';
import { cardClasses, Icon, PageHeader, Section, StatCard, useToast, type IconName } from '@/ui';
import { co2Hypothesis, formatCo2, formatPercent, pendingUsersHint } from './adminModel';

type Stats = Awaited<ReturnType<AdminService['dashboardStats']>>;

const SHORTCUTS: ReadonlyArray<{ to: string; icon: IconName; title: string; description: string }> = [
  { to: '/admin/users', icon: 'users', title: 'Utilisateurs', description: 'Activer, désactiver, attribuer le rôle administrateur.' },
  { to: '/admin/rides', icon: 'car', title: 'Trajets', description: 'Consulter et modérer les trajets publiés.' },
  { to: '/admin/settings', icon: 'settings', title: 'Paramètres tarifaires', description: 'Carburant, jours travaillés, arrondis, coûts inclus.' },
  { to: '/admin/audit', icon: 'history', title: 'Journal d’audit', description: 'Historique des actions sensibles.' },
];

export default function AdminDashboardPage() {
  const toast = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [pendingUsers, setPendingUsers] = useState<number | null>(null);
  // Échec du chargement des agrégats : « — » au lieu d'un squelette infini.
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    adminService.dashboardStats().then(
      (s) => current && setStats(s),
      (e: unknown) => {
        if (!current) return;
        setFailed(true);
        toast.error(e);
      },
    );
    // Compteur indépendant : un échec n'empêche pas l'affichage des autres indicateurs.
    adminService.countPendingUsers().then(
      (n) => current && setPendingUsers(n),
      (e: unknown) => current && toast.error(e),
    );
    return () => {
      current = false;
    };
  }, [toast]);

  const loading = stats === null && !failed;
  /** Valeur affichée : « — » si les agrégats n'ont pas pu être chargés. */
  const show = (v: string) => (stats === null && failed ? '—' : v);
  return (
    <>
      <PageHeader eyebrow="Administration" title="Tableau de bord" subtitle="Vue d’ensemble de l’activité de covoiturage MJS." />

      <section aria-label="Indicateurs" className="mb-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Comptes en attente"
          value={String(pendingUsers ?? 0)}
          hint={pendingUsersHint(pendingUsers ?? 0)}
          icon="bell"
          tone={pendingUsers ? 'warning' : 'default'}
          loading={pendingUsers === null}
          to={pendingUsers ? '/admin/users' : undefined}
        />
        <StatCard label="Utilisateurs" value={show(String(stats?.users ?? 0))} hint="Comptes créés" icon="users" loading={loading} to="/admin/users" />
        <StatCard
          label="Conducteurs actifs"
          value={show(String(stats?.activeDrivers ?? 0))}
          hint="Comptes actifs avec un véhicule renseigné"
          icon="car"
          loading={loading}
        />
        <StatCard
          label="Trajets actifs"
          value={show(String(stats?.openRides ?? 0))}
          hint="Trajets ouverts à venir"
          icon="route"
          tone="brand"
          loading={loading}
          to="/admin/rides"
        />
        <StatCard label="Réservations" value={show(String(stats?.bookings ?? 0))} hint="Places confirmées (tous trajets)" icon="seat" loading={loading} />
        <StatCard
          label="Taux de remplissage"
          value={show(formatPercent(stats?.fillRate ?? 0))}
          hint="Places occupées / proposées, trajets clôturés"
          icon="chart"
          tone="gold"
          loading={loading}
        />
        <StatCard
          label="CO₂ évité (indicatif)"
          value={show(formatCo2(stats?.co2SavedKg ?? 0))}
          hint={co2Hypothesis(CO2_KG_PER_KM)}
          icon="leaf"
          tone="success"
          loading={loading}
        />
      </section>

      <Section title="Gérer">
        <div className="grid gap-3 sm:grid-cols-2">
          {SHORTCUTS.map((s) => (
            <Link key={s.to} to={s.to} className={`${cardClasses({ interactive: true })} flex items-start gap-4`}>
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-sunken text-ink-soft">
                <Icon name={s.icon} size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">{s.title}</span>
                <span className="mt-0.5 block text-sm text-muted">{s.description}</span>
              </span>
              <Icon name="chevron-right" size={18} className="mt-1 shrink-0 text-faint" />
            </Link>
          ))}
        </div>
      </Section>
    </>
  );
}

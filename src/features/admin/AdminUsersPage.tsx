/** Administration — utilisateurs (§31) : consulter, activer / désactiver, attribuer / retirer le rôle ADMIN. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCurrentUser } from '@/app/session';
import { formatDate } from '@/domain/format';
import { adminService, type UserPrivate } from '@/services';
import { Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, Section, SkeletonList, TextField, UserAvatar, useToast } from '@/ui';
import { usePagedList } from '@/features/payments/usePagedList';
import { notifyCountsChanged } from '@/layout/usePendingRequests';
import { applyUserValidated, canDemoteFromAdmin, canEditUser, canPromoteToAdmin, filterUsers, userAccountState } from './adminModel';

type UserAction = { kind: 'active'; user: UserPrivate; next: boolean } | { kind: 'role'; user: UserPrivate; next: UserPrivate['role'] };

export default function AdminUsersPage() {
  const me = useCurrentUser();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [action, setAction] = useState<UserAction | null>(null);
  const fetchPage = useCallback((cursor: unknown) => adminService.listUsers({ cursor }), []);
  const list = usePagedList<UserPrivate>(fetchPage, 'users', toast.error);
  const visible = useMemo(() => filterUsers(list.items, query), [list.items, query]);

  // Comptes en attente de validation (nouveaux comptes inactifs jusqu'à validation ADMIN).
  const [pending, setPending] = useState<UserPrivate[] | null>(null);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [pendingFailed, setPendingFailed] = useState(false);
  useEffect(() => {
    let current = true;
    adminService.listPendingUsers().then(
      (users) => current && setPending(users),
      (e: unknown) => {
        if (!current) return;
        setPending([]);
        setPendingFailed(true);
        toast.error(e);
      },
    );
    return () => {
      current = false;
    };
  }, [toast]);

  const markValidated = (uid: string) => {
    notifyCountsChanged();
    setPending((p) => (p ? applyUserValidated({ pending: p, all: [] }, uid).pending : p));
    list.setItems((items) => applyUserValidated({ pending: [], all: items }, uid).all);
  };

  const validate = async (user: UserPrivate) => {
    setValidatingId(user.id);
    try {
      await adminService.setUserActive(user.id, true);
      markValidated(user.id);
      toast.success('Compte validé', `${user.firstName} ${user.lastName} peut maintenant se connecter.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setValidatingId(null);
    }
  };

  const confirm = async () => {
    if (!action) return;
    const { user } = action;
    try {
      if (action.kind === 'active') {
        await adminService.setUserActive(user.id, action.next);
        if (action.next) markValidated(user.id);
        else notifyCountsChanged();
        list.setItems((items) => items.map((u) => (u.id === user.id ? { ...u, active: action.next } : u)));
        toast.success(action.next ? 'Compte réactivé' : 'Compte désactivé', `${user.firstName} ${user.lastName}`);
      } else {
        await adminService.setUserRole(user.id, action.next);
        list.setItems((items) => items.map((u) => (u.id === user.id ? { ...u, role: action.next } : u)));
        toast.success(action.next === 'ADMIN' ? 'Rôle administrateur attribué' : 'Rôle administrateur retiré', `${user.firstName} ${user.lastName}`);
      }
      setAction(null);
    } catch (e) {
      toast.error(e);
    }
  };

  const name = action ? `${action.user.firstName} ${action.user.lastName}` : '';
  const dialog =
    action?.kind === 'active'
      ? action.next
        ? { title: `Réactiver le compte de ${name} ?`, message: 'La personne pourra de nouveau se connecter et utiliser MJS Move.', label: 'Réactiver', tone: 'dark' as const }
        : {
            title: `Désactiver le compte de ${name} ?`,
            message: 'Elle pourra encore se connecter, mais n’aura plus accès aux trajets, réservations, paiements et messages tant que son compte n’est pas réactivé. Ses trajets et paiements existants sont conservés.',
            label: 'Désactiver',
            tone: 'danger' as const,
          }
      : action?.kind === 'role'
        ? action.next === 'ADMIN'
          ? {
              title: `Nommer ${name} administrateur ?`,
              message: 'Accès complet : utilisateurs, trajets, paramètres tarifaires et journal d’audit.',
              label: 'Attribuer le rôle',
              tone: 'dark' as const,
            }
          : { title: `Retirer le rôle administrateur à ${name} ?`, message: 'La personne perdra l’accès à l’administration.', label: 'Retirer le rôle', tone: 'danger' as const }
        : null;

  return (
    <>
      <PageHeader eyebrow="Administration" title="Utilisateurs" back="/admin" backLabel="Tableau de bord" />

      <Section
        className="mb-8"
        title="Comptes en attente de validation"
        description="Les nouveaux comptes restent inactifs tant qu’un administrateur ne les a pas validés."
        action={pending && pending.length > 0 ? <Badge tone="warning">{pending.length}</Badge> : undefined}
      >
        {pending === null ? (
          <SkeletonList count={2} />
        ) : pendingFailed ? (
          <EmptyState
            icon="alert"
            title="File d’attente indisponible"
            description="Les comptes en attente n’ont pas pu être chargés. Ils restent repérables ci-dessous (badge « En attente »)."
          />
        ) : pending.length === 0 ? (
          <EmptyState icon="check" title="Aucun compte en attente" description="Toutes les inscriptions ont été traitées." />
        ) : (
          <Card padding="none" className="overflow-hidden border-warning/40">
            <ul className="divide-y divide-line">
              {pending.map((u) => {
                const fullName = `${u.firstName} ${u.lastName}`;
                return (
                  <li key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <UserAvatar name={fullName} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{fullName}</p>
                        <p className="truncate text-sm text-muted">
                          {u.email}
                          {u.homeAddress ? ` · ${u.homeAddress.city}` : ''} · inscrit le {formatDate(u.createdAt)}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="dark"
                      size="sm"
                      leftIcon="check"
                      loading={validatingId === u.id}
                      disabled={validatingId !== null && validatingId !== u.id}
                      onClick={() => void validate(u)}
                      className="shrink-0 self-end sm:self-auto"
                    >
                      Valider
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </Section>

      <h2 className="mb-3 font-display text-base font-semibold tracking-tight text-ink sm:text-lg">Tous les utilisateurs</h2>

      <div className="mb-5 max-w-md">
        <TextField
          label="Rechercher"
          hideLabel
          type="search"
          leftIcon="search"
          placeholder="Nom, e-mail, commune…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          hint={list.hasMore ? 'La recherche porte sur les utilisateurs chargés.' : undefined}
        />
      </div>

      {list.loading ? (
        <SkeletonList count={5} />
      ) : visible.length === 0 ? (
        <EmptyState icon="users" title={query ? 'Aucun utilisateur ne correspond' : 'Aucun utilisateur'} description={query ? 'Essayez un autre terme ou chargez plus d’utilisateurs.' : undefined} />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <ul className="divide-y divide-line">
            {visible.map((u) => {
              const self = !canEditUser(me.id, u);
              const fullName = `${u.firstName} ${u.lastName}`;
              const state = userAccountState(u);
              return (
                <li key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <UserAvatar name={fullName} size="md" tone={u.active ? 'auto' : 'ink'} />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                        <span className="truncate">{fullName}</span>
                        {self && <Badge tone="neutral">Vous</Badge>}
                        {u.role === 'ADMIN' && (
                          <Badge tone="ink" icon="shield">
                            Admin
                          </Badge>
                        )}
                        {state === 'PENDING' && (
                          <Badge tone="warning" dot>
                            En attente
                          </Badge>
                        )}
                        {state === 'DISABLED' && (
                          <Badge tone="danger" dot>
                            Désactivé
                          </Badge>
                        )}
                      </p>
                      <p className="truncate text-sm text-muted">
                        {u.email}
                        {u.homeAddress ? ` · ${u.homeAddress.city}` : ' · adresse non renseignée'} · inscrit le {formatDate(u.createdAt)}
                      </p>
                    </div>
                  </div>
                  {!self && (
                    <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                      {(canDemoteFromAdmin(u) || canPromoteToAdmin(u)) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon="shield"
                          onClick={() => setAction({ kind: 'role', user: u, next: canDemoteFromAdmin(u) ? 'USER' : 'ADMIN' })}
                        >
                          {canDemoteFromAdmin(u) ? 'Retirer admin' : 'Nommer admin'}
                        </Button>
                      )}
                      {state === 'PENDING' ? (
                        <Button
                          variant="dark"
                          size="sm"
                          leftIcon="check"
                          loading={validatingId === u.id}
                          disabled={validatingId !== null && validatingId !== u.id}
                          onClick={() => void validate(u)}
                        >
                          Valider
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={u.active ? 'lock' : 'check'}
                          onClick={() => setAction({ kind: 'active', user: u, next: !u.active })}
                        >
                          {u.active ? 'Désactiver' : 'Réactiver'}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {list.hasMore && !list.loading && (
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" onClick={() => void list.loadMore()} loading={list.loadingMore}>
            Voir plus
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog !== null}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.label}
        tone={dialog?.tone}
        onConfirm={confirm}
        onCancel={() => setAction(null)}
      />
    </>
  );
}

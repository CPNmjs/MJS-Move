/** Administration — journal d'audit (§30) : actions sensibles, plus récentes d'abord. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDateTime } from '@/domain/format';
import { adminService, type AuditLog } from '@/services';
import { Badge, Button, Card, EmptyState, PageHeader, SkeletonList, useToast } from '@/ui';
import { usePagedList } from '@/features/payments/usePagedList';
import {
  AUDIT_ACTION_LABEL,
  AUDIT_ACTION_TONE,
  auditPersonLabel,
  auditTargetLabel,
  auditUids,
  describeAuditDetails,
  type AuditNames,
} from './adminModel';

/** Résout les uid des entrées chargées en noms lisibles (au fil de la pagination, sans re-demander). */
function useDisplayNames(logs: readonly AuditLog[]): AuditNames {
  const [names, setNames] = useState<Record<string, string | null>>({});
  const requested = useRef(new Set<string>());

  useEffect(() => {
    const missing = auditUids(logs).filter((u) => !requested.current.has(u));
    if (missing.length === 0) return;
    for (const u of missing) requested.current.add(u);
    // Pas d'annulation au changement de `logs` : chaque lot reste utile pour les pages suivantes.
    adminService
      .resolveDisplayNames(missing)
      .then((resolved) =>
        setNames((prev) => {
          const next = { ...prev };
          for (const u of missing) next[u] = resolved[u] ?? null;
          return next;
        }),
      )
      .catch(() => {
        // Noms facultatifs : en cas d'échec, on retentera au prochain chargement de page.
        for (const u of missing) requested.current.delete(u);
      });
  }, [logs]);

  return names;
}

export default function AdminAuditPage() {
  const toast = useToast();
  const fetchPage = useCallback((cursor: unknown) => adminService.listAuditLogs({ cursor }), []);
  const list = usePagedList<AuditLog>(fetchPage, 'audit', toast.error);
  const names = useDisplayNames(list.items);

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Journal d’audit"
        subtitle="Réservations, trajets, paiements, paramètres et comptes : chaque action sensible est tracée."
        back="/admin"
        backLabel="Tableau de bord"
      />

      {list.loading ? (
        <SkeletonList count={5} />
      ) : list.items.length === 0 ? (
        <EmptyState icon="history" title="Journal vide" description="Les actions sensibles apparaîtront ici." />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <ol className="divide-y divide-line">
            {list.items.map((log) => {
              const details = describeAuditDetails(log);
              const actor = auditPersonLabel(log.actorId, names);
              const target = auditTargetLabel(log, names);
              return (
                <li key={log.id} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
                  <time dateTime={log.createdAt.toISOString()} className="shrink-0 text-sm text-muted tabular sm:w-44">
                    {formatDateTime(log.createdAt)}
                  </time>
                  <div className="min-w-0 flex-1">
                    <Badge tone={AUDIT_ACTION_TONE[log.action]} dot>
                      {AUDIT_ACTION_LABEL[log.action] ?? log.action}
                    </Badge>
                    <p className="mt-1 break-words text-sm text-ink">
                      <span title={target.title}>{target.label}</span>
                    </p>
                    {details && <p className="mt-0.5 break-words text-sm text-ink-soft">{details}</p>}
                    <p className="mt-0.5 text-xs text-muted">
                      Par{' '}
                      <span title={actor.title} className="font-medium text-ink-soft">
                        {actor.label}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Card>
      )}

      {list.hasMore && !list.loading && (
        <div className="mt-5 flex justify-center">
          <Button variant="secondary" onClick={() => void list.loadMore()} loading={list.loadingMore}>
            Voir plus
          </Button>
        </div>
      )}
    </>
  );
}

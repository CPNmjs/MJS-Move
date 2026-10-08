import { cn } from './cn';

export interface SkeletonProps {
  className?: string;
  /** Forme arrondie complète (avatars). */
  circle?: boolean;
}

/** Bloc de chargement animé. Dimensionner via `className` (ex. `h-4 w-32`). */
export function Skeleton({ className, circle }: SkeletonProps) {
  return (
    <span
      aria-hidden
      className={cn(
        'block animate-shimmer bg-[linear-gradient(90deg,var(--color-sunken)_0%,#f8f6f3_50%,var(--color-sunken)_100%)] bg-[length:200%_100%]',
        circle ? 'rounded-full' : 'rounded-md',
        className,
      )}
    />
  );
}

/** Plusieurs lignes de texte fictives. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('space-y-2', className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3.5', i === lines - 1 ? 'w-3/5' : 'w-full')} />
      ))}
    </div>
  );
}

/** Carte fictive (forme d'une RideCard / PaymentCard) pendant le chargement d'une liste. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn('rounded-card border border-line bg-surface p-4 shadow-card sm:p-5', className)} aria-hidden>
      <div className="flex items-start gap-3">
        <div className="w-14 space-y-1.5">
          <Skeleton className="h-5 w-12" />
          <Skeleton className="h-3 w-10" />
        </div>
        <div className="flex-1 space-y-2.5 pt-0.5">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <Skeleton className="h-5 w-14" />
      </div>
      <div className="mt-4 flex items-center gap-3 border-t border-line pt-3">
        <Skeleton circle className="size-6" />
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="ml-auto h-5 w-16 rounded-full" />
      </div>
    </div>
  );
}

/** Liste de cartes fictives avec annonce accessible « Chargement… ». */
export function SkeletonList({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('space-y-3', className)} role="status">
      <span className="sr-only">Chargement…</span>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

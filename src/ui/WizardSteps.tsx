import { cn } from './cn';
import { Icon } from './Icon';

export interface WizardStep {
  id: string;
  label: string;
}

export interface WizardStepsProps {
  steps: ReadonlyArray<WizardStep>;
  /** Index (0-based) de l'étape courante. */
  current: number;
  /** Permet de revenir à une étape déjà franchie (index < current). */
  onStepClick?: (index: number) => void;
  className?: string;
}

/**
 * Progression d'un parcours en plusieurs étapes (§38).
 * Mobile : « Étape 2 sur 7 · Destination » + barre de progression. Desktop (≥ lg) : liste verticale des étapes.
 * Utiliser `orientation` via la mise en page : placer le composant dans une colonne latérale sur desktop.
 */
export function WizardSteps({ steps, current, onStepClick, className }: WizardStepsProps) {
  const total = steps.length;
  const cur = steps[current];
  const pct = total > 1 ? (current / (total - 1)) * 100 : 100;
  return (
    <nav aria-label="Étapes" className={className}>
      {/* Compact (mobile) */}
      <div className="lg:hidden">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium text-ink">{cur?.label}</span>
          <span className="text-muted tabular">
            Étape {current + 1} sur {total}
          </span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out" style={{ width: `${Math.max(pct, 4)}%` }} />
        </div>
      </div>

      {/* Liste (desktop) */}
      <ol className="hidden flex-col gap-1 lg:flex">
        {steps.map((s, i) => {
          const done = i < current;
          const isCur = i === current;
          const clickable = done && onStepClick;
          const inner = (
            <>
              <span
                className={cn(
                  'inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors',
                  done && 'bg-ink text-white',
                  isCur && 'bg-brand text-white shadow-brand',
                  !done && !isCur && 'border border-line-strong bg-surface text-muted',
                )}
              >
                {done ? <Icon name="check" size={14} strokeWidth={2.5} /> : i + 1}
              </span>
              <span className={cn('text-sm', isCur ? 'font-semibold text-ink' : done ? 'text-ink-soft' : 'text-muted')}>{s.label}</span>
            </>
          );
          return (
            <li key={s.id} aria-current={isCur ? 'step' : undefined}>
              {clickable ? (
                <button type="button" onClick={() => onStepClick(i)} className="flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left hover:bg-ink/[0.04]">
                  {inner}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-2 py-1.5">{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Alias : `Stepper` = `WizardSteps`. */
export const Stepper = WizardSteps;

import { useId, useState, type ReactNode } from 'react';
import type { RideSnapshot, RoundingRule } from '@/domain/types';
import { formatFuelPrice, formatMoney, plural } from '@/domain/format';
import { cn } from './cn';
import { Icon } from './Icon';

export interface PriceSummaryProps {
  snapshot: RideSnapshot;
  /**
   * Le parking / péage sont-ils inclus dans `calculatedTripCostCents` ?
   * Par défaut déduit du snapshot (somme des postes = total).
   */
  includeParking?: boolean;
  includeToll?: boolean;
  /** Nombre de passagers confirmés utilisé pour la part (estimation : seatsTaken + 1). */
  passengers?: number;
  /** Coefficient de distance §20, [0,1]. */
  coefficient?: number;
  /** Lieu de prise en charge à partir duquel le coefficient est calculé (domicile ou point de RDV convenu). */
  coefficientBasis?: 'HOME' | 'MEETING_POINT';
  /** Phrase précisant la base (ex. « Calculée depuis le point de RDV convenu (Gare) ») ; défaut selon `coefficientBasis`. */
  coefficientBasisLabel?: string;
  /** Distance restante prise en charge → destination (km, vol d'oiseau), affichée avec le coefficient. */
  pickupToDestinationKm?: number;
  /** Part calculée (centimes) — fournie par le module pricing, jamais recalculée ici. */
  shareCents?: number;
  /** `estimated` (défaut) : « Participation estimée » ; `final` : « Participation finale ». */
  shareKind?: 'estimated' | 'final';
  /** Affiche le bloc « Comment est calculé ce montant ? » (déplié si `explanationOpen`). */
  showExplanation?: boolean;
  explanationOpen?: boolean;
  title?: string;
  className?: string;
}

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

const ROUNDING_LABEL: Record<RoundingRule, string> = {
  CENT: 'au centime',
  FIVE_CENTS: 'aux 5 centimes',
  TEN_CENTS: 'aux 10 centimes',
  FIFTY_CENTS: 'aux 50 centimes',
};

/**
 * Convention pricing : `parkingDailyCostCents` / `tollUsedCents` sont les montants APPLIQUÉS (0 si exclus)
 * et total = carburant + parking + péage. Un parking à 0 alors qu'un coût annuel existe ⇒ parking exclu.
 */
function inferInclusions(s: RideSnapshot): { parking: boolean; toll: boolean } {
  return { parking: !(s.parkingDailyCostCents === 0 && s.annualParkingCostUsedCents > 0), toll: true };
}

function Row({
  label,
  detail,
  note,
  value,
  muted,
}: {
  label: string;
  detail?: string;
  /** Mention complémentaire sous le détail (ex. plafond MJS du parking). */
  note?: ReactNode;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0">
        <span className={cn('text-sm', muted ? 'text-muted' : 'text-ink-soft')}>{label}</span>
        {detail && <span className="block text-xs text-muted">{detail}</span>}
        {note}
      </dt>
      <dd className={cn('shrink-0 text-sm tabular', muted ? 'text-muted line-through' : 'font-medium text-ink')}>{value}</dd>
    </div>
  );
}

/**
 * Détail du coût d'un trajet à partir de son snapshot figé (§17-§22) : carburant, parking journalier, péage, total,
 * et éventuellement la participation du passager avec l'explication du calcul.
 */
export function PriceSummary({
  snapshot: s,
  includeParking,
  includeToll,
  passengers,
  coefficient,
  coefficientBasis,
  coefficientBasisLabel,
  pickupToDestinationKm,
  shareCents,
  shareKind = 'estimated',
  showExplanation = true,
  explanationOpen = false,
  title = 'Coût du trajet',
  className,
}: PriceSummaryProps) {
  const inferred = inferInclusions(s);
  const parkingOn = includeParking ?? inferred.parking;
  const tollOn = includeToll ?? inferred.toll;
  const [open, setOpen] = useState(explanationOpen);
  const explId = useId();
  const fuelPrice = formatFuelPrice(s.fuelPriceUsedCents);
  const baseCents = passengers && passengers > 0 ? Math.round(s.calculatedTripCostCents / passengers) : null;

  return (
    <section className={cn('rounded-card border border-line bg-surface p-4 shadow-card sm:p-5', className)} aria-label={title}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {s.distanceSource === 'ESTIMATED' && (
          <span className="inline-flex items-center gap-1 text-xs text-warning-ink" title="Distance estimée (vol d'oiseau × 1,3) — service d'itinéraire indisponible">
            <Icon name="info" size={14} /> Distance estimée
          </span>
        )}
      </div>
      <dl className="mt-2 divide-y divide-line">
        <Row
          label="Carburant"
          detail={`${nf1.format(s.roadDistanceKm)} km × ${nf1.format(s.consumptionUsed)} L/100 km × ${fuelPrice}`}
          value={formatMoney(s.fuelCostCents)}
        />
        <Row
          label="Parking (part journalière)"
          detail={
            !parkingOn
              ? 'Non inclus'
              : s.annualParkingCostUsedCents > 0
                ? `${formatMoney(s.annualParkingCostUsedCents)} / an ÷ ${s.workingDaysUsed} jours travaillés`
                : 'Aucun coût de parking déclaré'
          }
          note={
            parkingOn && s.parkingCapApplied ? (
              <span className="mt-0.5 flex items-center gap-1 text-xs text-info-ink">
                <Icon name="info" size={13} className="shrink-0" />
                Parking plafonné à {formatMoney(s.annualParkingCostUsedCents)}/an (règle MJS)
              </span>
            ) : undefined
          }
          value={formatMoney(s.parkingDailyCostCents)}
          muted={!parkingOn}
        />
        <Row label="Péage" detail={tollOn ? undefined : 'Non inclus'} value={formatMoney(s.tollUsedCents)} muted={!tollOn} />
        <div className="flex items-baseline justify-between gap-4 pt-3">
          <dt className="text-sm font-semibold text-ink">Total du trajet</dt>
          <dd className="font-display text-base font-semibold text-ink tabular">{formatMoney(s.calculatedTripCostCents)}</dd>
        </div>
      </dl>

      {shareCents !== undefined && (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-[12px] bg-ink px-4 py-3.5 text-white">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-white/70">
              {shareKind === 'final' ? 'Participation finale' : 'Participation estimée'}
            </p>
            {shareKind === 'estimated' && <p className="mt-0.5 text-xs text-white/70">Peut baisser si d'autres passagers rejoignent le trajet</p>}
          </div>
          <p className="font-display text-2xl font-semibold tabular">{formatMoney(shareCents)}</p>
        </div>
      )}

      {showExplanation && (
        <div className="mt-3">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-ink-soft hover:text-ink"
            aria-expanded={open}
            aria-controls={explId}
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name="info" size={16} />
            Comment est calculé ce montant ?
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
          </button>
          {open && (
            <div id={explId} className="mt-2 space-y-2 rounded-[12px] bg-sunken p-3.5 text-sm leading-relaxed text-ink-soft animate-fade-in">
              <p>
                Le coût du trajet additionne le <strong className="font-medium text-ink">carburant</strong> (distance routière × consommation du
                véhicule × prix du litre fixé par MJS)
                {parkingOn && s.parkingDailyCostCents > 0 && <>, la <strong className="font-medium text-ink">part journalière du parking</strong> (coût annuel ÷ jours travaillés)</>}
                {tollOn && <> et le <strong className="font-medium text-ink">péage</strong></>}.
              </p>
              <p>
                Ce coût est partagé entre les passagers confirmés uniquement : le conducteur n'est pas compté.
                {baseCents !== null && passengers !== undefined && (
                  <>
                    {' '}
                    Avec {passengers} {plural(passengers, 'passager', 'passagers')} : {formatMoney(s.calculatedTripCostCents)} ÷ {passengers} ={' '}
                    {formatMoney(baseCents)}.
                  </>
                )}
              </p>
              {coefficient !== undefined && coefficient < 1 && (
                <p>
                  Vous êtes pris en charge en cours de route : vous ne payez que la proportion de distance restante jusqu'à la destination
                  (coefficient {nf2.format(coefficient)}).
                </p>
              )}
              {coefficient !== undefined && (coefficientBasis !== undefined || coefficientBasisLabel !== undefined) && (
                <p>
                  {coefficientBasisLabel ??
                    (coefficientBasis === 'MEETING_POINT' ? 'Calculée depuis le point de RDV convenu' : 'Calculée depuis votre domicile')}
                  {pickupToDestinationKm !== undefined && <> : {nf1.format(pickupToDestinationKm)} km restants jusqu'à la destination</>}
                  {' '}— coefficient {Math.round(Math.min(1, Math.max(0, coefficient)) * 100)}&nbsp;%.
                </p>
              )}
              <p className="text-xs text-muted">
                Montant arrondi {ROUNDING_LABEL[s.rounding]}. Les paramètres sont figés à la publication du trajet. Le règlement se fait
                directement entre collègues, hors de l'application.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

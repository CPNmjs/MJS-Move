import { formatMoney } from '@/domain/format';
import { Icon } from '@/ui';

/**
 * Rappel du plafond MJS sous la saisie du parking annuel, avec un avertissement NON bloquant si la saisie
 * le dépasse : la valeur saisie est conservée, c'est le calcul du trajet qui la plafonne.
 */
export function ParkingCapHint({ capCents, valueCents }: { capCents: number | null | undefined; valueCents: number | null }) {
  if (capCents === null || capCents === undefined) return null;
  const over = valueCents !== null && valueCents > capCents;
  return (
    <div className="mt-2 space-y-1.5 text-sm" aria-live="polite">
      <p className="text-muted">Plafond fixé par MJS : {formatMoney(capCents)}/an</p>
      {over && (
        <p className="flex items-start gap-2 rounded-[12px] bg-warning-soft px-3 py-2 text-warning-ink">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <span>
            Votre montant dépasse le plafond fixé par MJS : il est conservé dans votre profil, mais le coût des trajets sera calculé
            avec {formatMoney(capCents)}/an.
          </span>
        </p>
      )}
    </div>
  );
}

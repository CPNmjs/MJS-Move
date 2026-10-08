import { formatDistance } from '@/domain/geo';
import { Badge } from './Badge';

export interface DistanceBadgeProps {
  /** Distance en km (vol d'oiseau domicile → départ en général). */
  km: number;
  /** Suffixe (défaut « de chez vous »). Passer `''` pour n'afficher que la distance. */
  suffix?: string;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Distance lisible avec pastille de proximité : ≤ 2 km vert, ≤ 5 km neutre, au-delà ambre.
 * @example <DistanceBadge km={result.distanceKm} />
 */
export function DistanceBadge({ km, suffix = 'de chez vous', size, className }: DistanceBadgeProps) {
  const tone = km <= 2 ? 'success' : km <= 5 ? 'neutral' : 'warning';
  return (
    <Badge tone={tone} icon="map-pin" size={size} className={className}>
      <span className="tabular">{formatDistance(km)}</span>
      {suffix && <span className="font-normal"> {suffix}</span>}
    </Badge>
  );
}

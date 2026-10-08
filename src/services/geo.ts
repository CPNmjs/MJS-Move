/**
 * Géocodage et distance routière — APIs publiques gratuites, sans clé.
 * - Autocomplétion France + Suisse, en parallèle : Géoplateforme IGN `https://data.geopf.fr/geocodage/search`
 *   (index=address, limit 6) et swisstopo `https://api3.geo.admin.ch/rest/services/api/SearchServer`
 *   (type=locations, origins=address, sr=4326). Fusion dédoublonnée ; CH d'abord si la requête contient
 *   un NPA à 4 chiffres ou un nom de canton. Une source KO suffit à l'autre.
 * - Itinéraire : IGN `https://data.geopf.fr/navigation/itineraire` (bdtopo-osrm, car, fastest)
 *   → fallback OSRM public → fallback vol d'oiseau × 1,3 (`ESTIMATED`).
 *   Si l'un des points est en Suisse (origine swisstopo connue, sinon polygone simplifié), IGN — qui ne couvre
 *   que la France — est sauté : OSRM directement, sans avertissement console.
 * Chaque appel réseau a un timeout de 6 s.
 */
import { haversineKm } from '../domain/geo';
import { AppError, type GeoService } from './contracts';
import type { Address, GeoPoint } from '../domain/types';

const GEOCODE_URL = 'https://data.geopf.fr/geocodage/search';
const SWISS_SEARCH_URL = 'https://api3.geo.admin.ch/rest/services/api/SearchServer';
const IGN_ROUTE_URL = 'https://data.geopf.fr/navigation/itineraire';
const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';
const TIMEOUT_MS = 6000;
/** Facteur appliqué à la distance à vol d'oiseau quand aucun service de routage ne répond. */
export const ESTIMATED_ROAD_FACTOR = 1.3;

/** fetch JSON avec timeout ; `outer` permet à l'appelant d'annuler (AbortError propagée telle quelle). */
async function fetchJson(url: string, outer?: AbortSignal): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('Timeout', 'TimeoutError')), TIMEOUT_MS);
  const onOuterAbort = () => ctrl.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

const isPoint = (p: GeoPoint) =>
  Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

const round1 = (km: number) => Math.round(km * 10) / 10;

interface GeocodeFeature {
  geometry?: { coordinates?: unknown };
  properties?: { label?: unknown; city?: unknown; postcode?: unknown; name?: unknown };
}

export function mapGeocodeResponse(json: unknown): Address[] {
  const features = (json as { features?: unknown })?.features;
  if (!Array.isArray(features)) return [];
  const out: Address[] = [];
  for (const f of features as GeocodeFeature[]) {
    const coords = f.geometry?.coordinates;
    const p = f.properties ?? {};
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const [lng, lat] = coords as [unknown, unknown];
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    const label = typeof p.label === 'string' ? p.label : typeof p.name === 'string' ? p.name : '';
    if (!label) continue;
    out.push({
      label,
      city: typeof p.city === 'string' ? p.city : '',
      postcode: typeof p.postcode === 'string' ? p.postcode : '',
      location: { lat, lng },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Suisse : swisstopo SearchServer (api3.geo.admin.ch), gratuit, sans clé.
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&lt;': '<', '&gt;': '>' };
const decodeEntities = (s: string) => s.replace(/&(amp|quot|#39|apos|lt|gt);/g, (m) => ENTITIES[m] ?? m);
const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

interface SwissResult {
  attrs?: { label?: unknown; lat?: unknown; lon?: unknown; origin?: unknown };
}

/** Mappe une réponse SearchServer (type=locations, origins=address, sr=4326) en Address. */
export function mapSwisstopoResponse(json: unknown): Address[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Address[] = [];
  for (const r of results as SwissResult[]) {
    const a = r.attrs ?? {};
    const lat = a.lat;
    const lng = a.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number' || typeof a.label !== 'string') continue;
    if (a.origin !== undefined && a.origin !== 'address') continue;
    const raw = a.label;
    const label = stripTags(raw);
    if (!label) continue;
    // Format : "Rue du Rhône 100 <b>1204 Genève</b>" → NPA + localité dans la partie en gras.
    const bold = /<b>\s*(\d{4})\s+([^<]+?)\s*<\/b>/i.exec(raw) ?? /\b(\d{4})\s+(.+)$/.exec(label);
    out.push({
      label,
      city: bold?.[2] ? decodeEntities(bold[2]).trim() : '',
      postcode: bold?.[1] ?? '',
      location: { lat, lng },
    });
  }
  return out;
}

const CANTONS = [
  'zurich', 'zürich', 'berne', 'bern', 'lucerne', 'luzern', 'uri', 'schwyz', 'obwald', 'obwalden', 'nidwald',
  'nidwalden', 'glaris', 'glarus', 'zoug', 'zug', 'fribourg', 'freiburg', 'soleure', 'solothurn', 'bâle', 'bale',
  'basel', 'schaffhouse', 'schaffhausen', 'appenzell', 'saint-gall', 'st-gall', 'st. gallen', 'grisons',
  'graubünden', 'argovie', 'aargau', 'thurgovie', 'thurgau', 'tessin', 'ticino', 'vaud', 'valais', 'wallis',
  'neuchâtel', 'neuchatel', 'genève', 'geneve', 'genf', 'jura', 'suisse', 'schweiz', 'svizzera', 'switzerland',
];

/** La requête vise-t-elle plutôt la Suisse ? (NPA à 4 chiffres isolé, ou nom de canton / pays). */
export function looksSwiss(query: string): boolean {
  const q = query.toLowerCase();
  if (/(^|[^\d])\d{4}(?!\d)/.test(q)) return true;
  return CANTONS.some((c) => new RegExp(`(^|[\\s,'-])${c.replace(/[.]/g, '\\.')}($|[\\s,])`).test(q));
}

const SEARCH_MAX_RESULTS = 8;

/** Fusionne en dédoublonnant (même libellé normalisé ou mêmes coordonnées à ~10 m). */
export function mergeAddresses(primary: Address[], secondary: Address[], max = SEARCH_MAX_RESULTS): Address[] {
  const seen = new Set<string>();
  const out: Address[] = [];
  for (const a of [...primary, ...secondary]) {
    const kLabel = `l:${a.label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ')}`;
    const kPos = `p:${a.location.lat.toFixed(4)},${a.location.lng.toFixed(4)}`;
    if (seen.has(kLabel) || seen.has(kPos)) continue;
    seen.add(kLabel);
    seen.add(kPos);
    out.push(a);
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pays d'un point : origine connue (géocodeur) sinon polygone simplifié de la Suisse.
// ---------------------------------------------------------------------------

type Country = 'CH' | 'FR';

/**
 * Frontière suisse simplifiée [lng, lat] (~80 sommets), détaillée autour du canton de Genève
 * (Annemasse, Gaillard, Saint-Julien, Ferney = France ; Thônex, Veyrier, Plan-les-Ouates, Meyrin = Suisse).
 * Précision de l'ordre du kilomètre ailleurs : une erreur près de la frontière est sans gravité
 * (au pire OSRM au lieu d'IGN, ou IGN rejeté puis OSRM).
 */
const SWISS_BORDER: ReadonlyArray<readonly [number, number]> = [
  // Genève : rive sud du Léman puis frontière sud-est / sud / ouest
  [6.245, 46.305], [6.255, 46.265], [6.31, 46.245], [6.29, 46.215], [6.235, 46.205], [6.205, 46.193],
  [6.195, 46.17], [6.175, 46.158], [6.15, 46.152], [6.12, 46.142], [6.095, 46.145], [6.08, 46.152],
  [6.03, 46.14], [5.99, 46.135], [5.956, 46.14], [5.957, 46.15], [5.98, 46.19], [6.03, 46.228],
  [6.06, 46.24], [6.1, 46.243], [6.11, 46.25], [6.12, 46.275], [6.13, 46.31], [6.12, 46.36],
  // Jura (Vaud, Neuchâtel, Jura)
  [6.07, 46.465], [6.13, 46.56], [6.38, 46.73], [6.46, 46.8], [6.44, 46.92], [6.64, 46.98], [6.7, 47.04],
  [6.85, 47.13], [6.95, 47.24], [6.94, 47.33], [6.88, 47.36], [6.99, 47.45], [7.0, 47.5], [7.13, 47.5],
  [7.2, 47.44], [7.33, 47.44], [7.45, 47.46], [7.5, 47.53], [7.56, 47.58], [7.6, 47.59],
  // Rhin, Schaffhouse, lac de Constance
  [7.7, 47.54], [7.92, 47.55], [8.23, 47.62], [8.45, 47.58], [8.56, 47.81], [8.7, 47.72], [8.87, 47.66],
  [9.0, 47.67], [9.18, 47.66], [9.56, 47.5], [9.65, 47.45],
  // Liechtenstein, Autriche, Grisons
  [9.53, 47.27], [9.47, 47.1], [9.62, 47.05], [9.88, 46.93], [10.12, 46.85], [10.39, 46.99], [10.49, 46.94],
  [10.45, 46.75], [10.49, 46.62], [10.25, 46.62], [10.1, 46.42], [10.17, 46.25], [10.05, 46.22],
  [9.97, 46.38], [9.7, 46.3], [9.45, 46.48], [9.28, 46.5], [9.16, 46.17], [9.05, 46.0],
  // Tessin, Valais (Italie)
  [9.04, 45.82], [8.92, 45.84], [8.8, 45.99], [8.71, 46.1], [8.45, 46.3], [8.4, 46.45], [8.2, 46.33],
  [8.08, 46.26], [7.86, 45.92], [7.55, 45.98], [7.17, 45.86], [7.04, 45.92],
  // Mont-Blanc, Chablais, Léman (milieu du lac)
  [6.86, 46.05], [6.78, 46.3], [6.8, 46.4], [6.65, 46.45], [6.5, 46.44], [6.35, 46.4],
];

/** Point-dans-polygone (lancer de rayon), coordonnées [lng, lat]. */
function inPolygon(p: GeoPoint, poly: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Heuristique géographique : le point est-il (probablement) en Suisse ? */
export function isInSwitzerland(p: GeoPoint): boolean {
  if (p.lat < 45.8 || p.lat > 47.85 || p.lng < 5.95 || p.lng > 10.5) return false; // emprise
  return inPolygon(p, SWISS_BORDER);
}

/** Pays d'origine des adresses renvoyées par le géocodage (IGN = FR, swisstopo = CH), borné en taille. */
const knownOrigins = new Map<string, Country>();
const KNOWN_ORIGINS_MAX = 500;
const pointKey = (p: GeoPoint) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

function rememberOrigin(list: Address[], country: Country): Address[] {
  for (const a of list) {
    if (knownOrigins.size >= KNOWN_ORIGINS_MAX) {
      const oldest = knownOrigins.keys().next().value;
      if (oldest !== undefined) knownOrigins.delete(oldest);
    }
    knownOrigins.set(pointKey(a.location), country);
  }
  return list;
}

/** Pays d'un point : origine du géocodeur si connue, sinon polygone simplifié. */
export function countryOf(p: GeoPoint): Country {
  return knownOrigins.get(pointKey(p)) ?? (isInSwitzerland(p) ? 'CH' : 'FR');
}

async function searchFrance(q: string, signal?: AbortSignal): Promise<Address[]> {
  const params = new URLSearchParams({ q, index: 'address', limit: '6', autocomplete: '1' });
  return rememberOrigin(mapGeocodeResponse(await fetchJson(`${GEOCODE_URL}?${params.toString()}`, signal)), 'FR');
}

async function searchSwitzerland(q: string, signal?: AbortSignal): Promise<Address[]> {
  const params = new URLSearchParams({ searchText: q, type: 'locations', origins: 'address', sr: '4326', limit: '6' });
  return rememberOrigin(mapSwisstopoResponse(await fetchJson(`${SWISS_SEARCH_URL}?${params.toString()}`, signal)), 'CH');
}

/** Rejet attendu d'IGN (point hors France aimanté sur la frontière) : bascule OSRM sans avertissement. */
class OutOfCoverageError extends Error {}

async function ignRouteKm(from: GeoPoint, to: GeoPoint): Promise<number> {
  const params = new URLSearchParams({
    resource: 'bdtopo-osrm',
    start: `${from.lng},${from.lat}`,
    end: `${to.lng},${to.lat}`,
    profile: 'car',
    optimization: 'fastest',
    distanceUnit: 'kilometer',
    getSteps: 'false',
    getBbox: 'false',
    geometryFormat: 'geojson',
  });
  const json = (await fetchJson(`${IGN_ROUTE_URL}?${params.toString()}`)) as {
    distance?: unknown;
    distanceUnit?: unknown;
    start?: unknown;
    end?: unknown;
  };
  const raw = typeof json.distance === 'string' ? Number(json.distance) : json.distance;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) throw new Error('IGN: distance invalide');
  // Le graphe IGN (BD TOPO) ne couvre que la France : un point hors France (ex. Suisse) est "aimanté"
  // sur la frontière et la distance est fausse. On rejette alors le résultat (→ fallback OSRM).
  const snappedStart = parseLngLat(json.start);
  const snappedEnd = parseLngLat(json.end);
  if (
    (snappedStart && haversineKm(snappedStart, from) > MAX_SNAP_KM) ||
    (snappedEnd && haversineKm(snappedEnd, to) > MAX_SNAP_KM)
  ) {
    throw new OutOfCoverageError('IGN: point hors couverture (aimanté trop loin)');
  }
  return json.distanceUnit === 'meter' ? raw / 1000 : raw;
}

/** Distance max (km) entre un point demandé et son accroche sur le réseau routier. */
const MAX_SNAP_KM = 0.5;

function parseLngLat(v: unknown): GeoPoint | null {
  if (typeof v !== 'string') return null;
  const [lng, lat] = v.split(',').map(Number);
  return lng !== undefined && lat !== undefined && Number.isFinite(lng) && Number.isFinite(lat) ? { lat, lng } : null;
}

async function osrmRouteKm(from: GeoPoint, to: GeoPoint): Promise<number> {
  const url = `${OSRM_URL}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false&alternatives=false&steps=false`;
  const json = (await fetchJson(url)) as {
    code?: unknown;
    routes?: Array<{ distance?: unknown }>;
    waypoints?: Array<{ distance?: unknown }>;
  };
  const meters = json.routes?.[0]?.distance;
  if (json.code !== 'Ok' || typeof meters !== 'number' || !Number.isFinite(meters)) {
    throw new Error('OSRM: itinéraire introuvable');
  }
  if (json.waypoints?.some((w) => typeof w.distance === 'number' && w.distance > MAX_SNAP_KM * 1000)) {
    throw new Error('OSRM: point trop éloigné du réseau routier');
  }
  return meters / 1000;
}

export const geoService: GeoService = {
  async searchAddress(query, signal) {
    const q = query.trim();
    if (q.length < 3) return [];
    const [fr, ch] = await Promise.allSettled([searchFrance(q, signal), searchSwitzerland(q, signal)]);
    if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError'); // frappe suivante
    const frList = fr.status === 'fulfilled' ? fr.value : [];
    const chList = ch.status === 'fulfilled' ? ch.value : [];
    const merged = looksSwiss(q) ? mergeAddresses(chList, frList) : mergeAddresses(frList, chList);
    const failures = [fr, ch].filter((r) => r.status === 'rejected');
    for (const f of failures) console.warn('[geo] source de géocodage indisponible', (f as PromiseRejectedResult).reason);
    // Les deux sources ont répondu → liste (éventuellement vide = "aucun résultat").
    // Au moins une source KO et rien trouvé → on ne peut pas conclure : erreur explicite.
    if (merged.length === 0 && failures.length > 0) {
      throw new AppError(
        'INVALID_ADDRESS',
        failures.length === 2
          ? "Le service d'adresses ne répond pas. Réessayez dans un instant."
          : 'Adresse introuvable pour le moment. Précisez la saisie ou réessayez.',
      );
    }
    return merged;
  },

  async roadDistanceKm(from, to) {
    if (!isPoint(from) || !isPoint(to)) {
      throw new AppError('ROUTING_UNAVAILABLE', 'Coordonnées invalides : impossible de calculer la distance.');
    }
    // IGN (BD TOPO) ne couvre que la France : dès qu'un point est en Suisse, OSRM directement.
    const swiss = countryOf(from) === 'CH' || countryOf(to) === 'CH';
    const providers = swiss ? [osrmRouteKm] : [ignRouteKm, osrmRouteKm];
    for (const provider of providers) {
      try {
        const km = await provider(from, to);
        return { km: round1(km), source: 'ROUTING' as const };
      } catch (err) {
        if (!(err instanceof OutOfCoverageError)) console.warn('[geo] routage indisponible, fallback', err);
      }
    }
    return { km: round1(haversineKm(from, to) * ESTIMATED_ROAD_FACTOR), source: 'ESTIMATED' as const };
  },
};

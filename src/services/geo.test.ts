import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError } from './contracts';
import { geoService, looksSwiss, mapGeocodeResponse, mapSwisstopoResponse, mergeAddresses } from './geo';

const FR_BODY = {
  features: [
    {
      geometry: { coordinates: [6.2342, 46.1934] },
      properties: { label: '8 Rue de la Paix 74100 Annemasse', city: 'Annemasse', postcode: '74100' },
    },
  ],
};
const CH_BODY = {
  results: [
    {
      attrs: { label: 'Rue du Rhône 100 <b>1204 Genève</b>', lat: 46.2031, lon: 6.1521, origin: 'address' },
    },
  ],
};

const A = { lat: 46.1934, lng: 6.2342 }; // Annemasse
const B = { lat: 46.15, lng: 6.1 };

function respond(body: unknown, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as Response);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mapGeocodeResponse', () => {
  it('mappe les features IGN en Address', () => {
    const out = mapGeocodeResponse({
      features: [
        {
          geometry: { coordinates: [6.2342, 46.1934] },
          properties: { label: '8 Rue de la Paix 74100 Annemasse', city: 'Annemasse', postcode: '74100' },
        },
        { geometry: { coordinates: ['x'] }, properties: { label: 'invalide' } },
      ],
    });
    expect(out).toEqual([
      { label: '8 Rue de la Paix 74100 Annemasse', city: 'Annemasse', postcode: '74100', location: { lat: 46.1934, lng: 6.2342 } },
    ]);
    expect(mapGeocodeResponse(null)).toEqual([]);
  });
});

describe('geoService.searchAddress', () => {
  it('ne requête pas sous 3 caractères', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await geoService.searchAddress('ab')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('interroge IGN (index=address, limit 6) et swisstopo (locations/address/sr=4326) en parallèle', async () => {
    const fetchMock = vi.fn((url: string) => (url.includes('geopf') ? respond(FR_BODY) : respond(CH_BODY)));
    vi.stubGlobal('fetch', fetchMock);
    await geoService.searchAddress('rue de la paix');
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toHaveLength(2);
    const ign = urls.find((u) => u.includes('data.geopf.fr/geocodage/search'))!;
    expect(ign).toContain('index=address');
    expect(ign).toContain('limit=6');
    const ch = urls.find((u) => u.includes('api3.geo.admin.ch/rest/services/api/SearchServer'))!;
    expect(ch).toContain('type=locations');
    expect(ch).toContain('origins=address');
    expect(ch).toContain('sr=4326');
  });

  it('réponses FR seules', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond(FR_BODY) : respond({ results: [] }))));
    const res = await geoService.searchAddress('8 rue de la paix annemasse');
    expect(res.map((a) => a.city)).toEqual(['Annemasse']);
  });

  it('réponses CH seules (label sans balises, NPA, localité)', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond({ features: [] }) : respond(CH_BODY))));
    const res = await geoService.searchAddress('rue du rhone 100 geneve');
    expect(res[0]).toEqual({
      label: 'Rue du Rhône 100 1204 Genève',
      city: 'Genève',
      postcode: '1204',
      location: { lat: 46.2031, lng: 6.1521 },
    });
  });

  it('mixte : FR d’abord par défaut, CH d’abord si NPA suisse ou canton, dédoublonnage', async () => {
    const dupFr = { features: [...FR_BODY.features, FR_BODY.features[0]] };
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond(dupFr) : respond(CH_BODY))));
    const def = await geoService.searchAddress('rue de la paix');
    expect(def.map((a) => a.postcode)).toEqual(['74100', '1204']);
    const npa = await geoService.searchAddress('rue de la paix 1204');
    expect(npa.map((a) => a.postcode)).toEqual(['1204', '74100']);
    const canton = await geoService.searchAddress('rue de la paix, Genève');
    expect(canton[0]?.postcode).toBe('1204');
  });

  it('une source KO : l’autre suffit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? Promise.reject(new TypeError('down')) : respond(CH_BODY))));
    expect(await geoService.searchAddress('rue du rhone')).toHaveLength(1);
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond(FR_BODY) : respond({}, false))));
    expect(await geoService.searchAddress('rue de la paix')).toHaveLength(1);
  });

  it('les deux sources répondent sans résultat → liste vide', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond({ features: [] }) : respond({ results: [] }))));
    expect(await geoService.searchAddress('zzzz introuvable')).toEqual([]);
  });

  it('les deux KO, ou une KO et l’autre vide → INVALID_ADDRESS', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fail'))));
    await expect(geoService.searchAddress('rue de rivoli')).rejects.toMatchObject({ code: 'INVALID_ADDRESS' });
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond({ features: [] }) : respond({}, false))));
    await expect(geoService.searchAddress('rue de rivoli')).rejects.toMatchObject({ code: 'INVALID_ADDRESS' });
  });

  it('annulation par l’appelant : erreur d’abandon propagée (pas INVALID_ADDRESS)', async () => {
    const ctrl = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')))),
      ),
    );
    const p = geoService.searchAddress('rue de rivoli', ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.not.toBeInstanceOf(AppError);
  });
});

describe('looksSwiss / mapSwisstopoResponse / mergeAddresses', () => {
  it('détecte NPA à 4 chiffres et cantons, pas les codes postaux français', () => {
    expect(looksSwiss('rue du rhône 1204')).toBe(true);
    expect(looksSwiss('avenue de la gare lausanne vaud')).toBe(true);
    expect(looksSwiss('rue de la paix 74100 annemasse')).toBe(false);
    expect(looksSwiss('rue de la paix')).toBe(false);
  });

  it('ignore les résultats invalides et décode les entités', () => {
    const out = mapSwisstopoResponse({
      results: [
        { attrs: { label: 'Chemin d&#39;Arve 2 <b>1227 Carouge GE</b>', lat: 46.18, lon: 6.14, origin: 'address' } },
        { attrs: { label: 'Genève', lat: 46.2, lon: 6.1, origin: 'gg25' } },
        { attrs: { label: 'x', lat: 'a', lon: 6 } },
      ],
    });
    expect(out).toEqual([{ label: "Chemin d'Arve 2 1227 Carouge GE", city: 'Carouge GE', postcode: '1227', location: { lat: 46.18, lng: 6.14 } }]);
    expect(mapSwisstopoResponse(null)).toEqual([]);
  });

  it('mergeAddresses limite et dédoublonne par libellé ou position', () => {
    const a = { label: 'A', city: 'X', postcode: '1', location: { lat: 1, lng: 1 } };
    const b = { label: 'a', city: 'X', postcode: '1', location: { lat: 2, lng: 2 } };
    const c = { label: 'C', city: 'X', postcode: '1', location: { lat: 1.00001, lng: 1.00001 } };
    expect(mergeAddresses([a], [b, c])).toEqual([a]);
  });
});

describe('geoService.roadDistanceKm', () => {
  it('IGN OK → ROUTING', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => respond({ distance: 12.34, distanceUnit: 'kilometer', start: `${A.lng},${A.lat}`, end: `${B.lng},${B.lat}` })),
    );
    expect(await geoService.roadDistanceKm(A, B)).toEqual({ km: 12.3, source: 'ROUTING' });
  });

  it('IGN aimante un point hors France → fallback OSRM', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi.fn((url: string) =>
      url.includes('geopf')
        ? respond({ distance: 4.9, distanceUnit: 'kilometer', start: `${A.lng},${A.lat}`, end: '6.3,46.3' })
        : respond({ code: 'Ok', routes: [{ distance: 9692 }], waypoints: [{ distance: 40 }, { distance: 60 }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await geoService.roadDistanceKm(A, B)).toEqual({ km: 9.7, source: 'ROUTING' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tous les services KO → vol d’oiseau × 1,3 ESTIMATED', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(() => respond({}, false)));
    const res = await geoService.roadDistanceKm(A, B);
    expect(res.source).toBe('ESTIMATED');
    expect(res.km).toBeGreaterThan(10);
  });

  it('coordonnées invalides → ROUTING_UNAVAILABLE', async () => {
    await expect(geoService.roadDistanceKm({ lat: Number.NaN, lng: 0 }, B)).rejects.toBeInstanceOf(AppError);
  });
});

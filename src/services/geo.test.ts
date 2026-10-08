import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError } from './contracts';
import { countryOf, geoService, isInSwitzerland, looksSwiss, mapGeocodeResponse, mapSwisstopoResponse, mergeAddresses } from './geo';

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
const B = { lat: 45.8992, lng: 6.1294 }; // Annecy (France)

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

describe('isInSwitzerland / countryOf', () => {
  const swiss: Array<[string, number, number]> = [
    ['MJS Plan-les-Ouates', 46.16647, 6.10758],
    ['Genève Rue du Rhône', 46.2031, 6.1521],
    ['Thônex', 46.192, 6.198],
    ['Veyrier', 46.167, 6.185],
    ['Troinex', 46.162, 6.147],
    ['Bardonnex', 46.147, 6.103],
    ['Meyrin', 46.234, 6.08],
    ['Grand-Saconnex', 46.232, 6.12],
    ['Nyon', 46.383, 6.239],
    ['Lausanne', 46.519, 6.633],
    ['Martigny', 46.102, 7.072],
    ['Berne', 46.948, 7.447],
    ['Zurich', 47.377, 8.541],
    ['Bâle', 47.559, 7.588],
    ['Lugano', 46.004, 8.951],
    ['Chiasso', 45.835, 9.031],
    ['Saint-Moritz', 46.498, 9.838],
  ];
  const notSwiss: Array<[string, number, number]> = [
    ['Annemasse', 46.1934, 6.2342],
    ['Gaillard', 46.185, 6.207],
    ['Saint-Julien-en-Genevois', 46.144, 6.082],
    ['Collonges-sous-Salève', 46.141, 6.152],
    ['Saint-Genis-Pouilly', 46.243, 6.022],
    ['Ferney-Voltaire', 46.256, 6.108],
    ['Thonon-les-Bains', 46.371, 6.479],
    ['Évian', 46.401, 6.59],
    ['Annecy', 45.8992, 6.1294],
    ['Chamonix', 45.924, 6.869],
    ['Pontarlier', 46.904, 6.355],
    ['Mulhouse', 47.75, 7.336],
    ['Saint-Louis', 47.59, 7.56],
    ['Constance (DE)', 47.67, 9.17],
    ['Côme (IT)', 45.81, 9.085],
    ['Paris', 48.857, 2.352],
  ];
  it.each(swiss)('%s est en Suisse', (_n, lat, lng) => {
    expect(isInSwitzerland({ lat, lng })).toBe(true);
  });
  it.each(notSwiss)('%s n’est pas en Suisse', (_n, lat, lng) => {
    expect(isInSwitzerland({ lat, lng })).toBe(false);
  });

  it('l’origine du géocodeur prime sur le polygone', async () => {
    // Point swisstopo volontairement placé côté France du polygone (cas frontalier).
    const body = { results: [{ attrs: { label: 'Route frontière 1 <b>1255 Veyrier</b>', lat: 46.1801, lon: 6.2101, origin: 'address' } }] };
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('geopf') ? respond({ features: [] }) : respond(body))));
    expect(isInSwitzerland({ lat: 46.1801, lng: 6.2101 })).toBe(false);
    await geoService.searchAddress('route frontiere 1255');
    expect(countryOf({ lat: 46.1801, lng: 6.2101 })).toBe('CH');
  });
});

describe('geoService.roadDistanceKm — Suisse', () => {
  const MJS = { lat: 46.16647, lng: 6.10758 };
  const OSRM_OK = { code: 'Ok', routes: [{ distance: 9692 }], waypoints: [{ distance: 40 }, { distance: 60 }] };

  it('un point en Suisse → OSRM directement, sans appel IGN ni warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi.fn((url: string) => (url.includes('geopf') ? respond({}, false) : respond(OSRM_OK)));
    vi.stubGlobal('fetch', fetchMock);
    expect(await geoService.roadDistanceKm(A, MJS)).toEqual({ km: 9.7, source: 'ROUTING' });
    expect(await geoService.roadDistanceKm(MJS, A)).toEqual({ km: 9.7, source: 'ROUTING' });
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.every((u) => u.includes('router.project-osrm.org'))).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it('deux points en France → IGN d’abord', async () => {
    const fetchMock = vi.fn((_url: string) =>
      respond({ distance: 40.2, distanceUnit: 'kilometer', start: `${A.lng},${A.lat}`, end: `${B.lng},${B.lat}` }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await geoService.roadDistanceKm(A, B)).toEqual({ km: 40.2, source: 'ROUTING' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('data.geopf.fr/navigation/itineraire');
  });

  it('IGN rejeté pour aimantation : pas de warning (cas attendu)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('geopf')
          ? respond({ distance: 4.9, distanceUnit: 'kilometer', start: `${A.lng},${A.lat}`, end: '6.3,46.3' })
          : respond(OSRM_OK),
      ),
    );
    expect(await geoService.roadDistanceKm(A, B)).toEqual({ km: 9.7, source: 'ROUTING' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('Suisse et OSRM KO → ESTIMATED (avec warning)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn(() => respond({}, false)));
    const res = await geoService.roadDistanceKm(A, MJS);
    expect(res.source).toBe('ESTIMATED');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

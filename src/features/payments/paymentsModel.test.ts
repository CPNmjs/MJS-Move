import { describe, expect, it } from 'vitest';
import type { Payment } from '@/domain/types';
import {
  applyStatus,
  groupPendingByPassenger,
  keyFigures,
  mergeById,
  pendingIds,
  PERSPECTIVE_STORAGE_KEY,
  readPerspective,
  ridesCountLabel,
  writePerspective,
} from './paymentsModel';

let seq = 0;
function pay(over: Partial<Payment> = {}): Payment {
  seq += 1;
  return {
    id: `p${seq}`,
    rideId: `r${seq}`,
    bookingId: `p${seq}`,
    driverId: 'd1',
    passengerId: 'u1',
    driverName: 'Claire D.',
    passengerName: 'Paul Martin',
    rideDate: new Date('2026-10-07T07:30:00Z'),
    rideLabel: 'Annemasse → MJS',
    amountCents: 240,
    status: 'PENDING',
    createdAt: new Date('2026-10-07T18:00:00Z'),
    receivedAt: null,
    cancelledAt: null,
    ...over,
  };
}

describe('groupPendingByPassenger', () => {
  it('regroupe les PENDING par passager avec total (exemple §29 : 14.00 CHF)', () => {
    const amounts = [240, 320, 210, 280, 350];
    const paul = amounts.map((a, i) => pay({ amountCents: a, rideDate: new Date(Date.UTC(2026, 9, 12 - i)) }));
    const groups = groupPendingByPassenger(paul);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.totalCents).toBe(1400);
    expect(groups[0]?.payments).toHaveLength(5);
    // trié par date de trajet croissante
    const dates = groups[0]?.payments.map((p) => p.rideDate.getTime()) ?? [];
    expect(dates).toEqual([...dates].sort((a, b) => a - b));
  });

  it('ignore RECEIVED / CANCELLED et les doublons', () => {
    const a = pay({ amountCents: 100 });
    const groups = groupPendingByPassenger([a, a, pay({ status: 'RECEIVED' }), pay({ status: 'CANCELLED' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.totalCents).toBe(100);
  });

  it('trie les groupes par total décroissant puis par nom', () => {
    const groups = groupPendingByPassenger([
      pay({ passengerId: 'a', passengerName: 'Zoé', amountCents: 100 }),
      pay({ passengerId: 'b', passengerName: 'Anne', amountCents: 100 }),
      pay({ passengerId: 'c', passengerName: 'Marc', amountCents: 500 }),
    ]);
    expect(groups.map((g) => g.passengerName)).toEqual(['Marc', 'Anne', 'Zoé']);
  });

  it('liste vide → aucun groupe', () => {
    expect(groupPendingByPassenger([])).toEqual([]);
  });
});

describe('mergeById', () => {
  it('ajoute sans doublon et remplace les versions existantes', () => {
    const a = pay();
    const b = pay();
    const a2 = { ...a, amountCents: 999 };
    const out = mergeById([a, b], [a2, pay({ id: 'new' })]);
    expect(out.map((p) => p.id)).toEqual([a.id, b.id, 'new']);
    expect(out[0]?.amountCents).toBe(999);
  });
});

describe('applyStatus', () => {
  const at = new Date('2026-10-08T10:00:00Z');
  it('passe les PENDING ciblés en RECEIVED avec receivedAt', () => {
    const a = pay();
    const b = pay();
    const out = applyStatus([a, b], [a.id], 'RECEIVED', at);
    expect(out[0]).toMatchObject({ status: 'RECEIVED', receivedAt: at });
    expect(out[1]).toBe(b);
  });
  it('passe en CANCELLED avec cancelledAt et ne touche pas un paiement déjà reçu', () => {
    const a = pay({ status: 'RECEIVED' });
    const b = pay();
    const out = applyStatus([a, b], [a.id, b.id], 'CANCELLED', at);
    expect(out[0]).toBe(a);
    expect(out[1]).toMatchObject({ status: 'CANCELLED', cancelledAt: at });
  });
});

describe('pendingIds', () => {
  it('ne garde que les PENDING', () => {
    const a = pay();
    expect(pendingIds([a, pay({ status: 'RECEIVED' })])).toEqual([a.id]);
  });
});

describe('keyFigures', () => {
  const totals = { pendingCents: 3180, receivedCents: 9460, cancelledCents: 200, totalCents: 12640 };
  it('conducteur : à recevoir / reçu / annulé / total (exemple §26)', () => {
    const f = keyFigures('driver', totals);
    expect(f.map((x) => [x.key, x.cents])).toEqual([
      ['pending', 3180],
      ['received', 9460],
      ['cancelled', 200],
      ['total', 12640],
    ]);
    expect(f.filter((x) => x.tone === 'brand')).toHaveLength(1);
  });
  it('passager : total dû / réglé / en attente (exemple §28)', () => {
    const f = keyFigures('passenger', { pendingCents: 720, receivedCents: 1120, cancelledCents: 0, totalCents: 1840 });
    expect(f.map((x) => [x.label, x.cents])).toEqual([
      ['Total dû', 1840],
      ['Réglé', 1120],
      ['En attente', 720],
    ]);
  });
});

describe('ridesCountLabel', () => {
  it('accorde le pluriel', () => {
    expect(ridesCountLabel(1)).toBe('1 trajet');
    expect(ridesCountLabel(5)).toBe('5 trajets');
  });
});

describe('mémorisation du point de vue', () => {
  it('lit / écrit une valeur valide et ignore le reste', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readPerspective(storage)).toBeNull();
    writePerspective(storage, 'passenger');
    expect(store.get(PERSPECTIVE_STORAGE_KEY)).toBe('passenger');
    expect(readPerspective(storage)).toBe('passenger');
    store.set(PERSPECTIVE_STORAGE_KEY, 'hack');
    expect(readPerspective(storage)).toBeNull();
  });
  it('tolère un stockage absent ou qui lève', () => {
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readPerspective(null)).toBeNull();
    expect(readPerspective(throwing)).toBeNull();
    expect(() => writePerspective(throwing, 'driver')).not.toThrow();
  });
});

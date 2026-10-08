import { describe, expect, it } from 'vitest';
import type { Booking, Ride } from '@/domain/types';
import {
  appendUnique,
  bookingShare,
  finalShareLines,
  formatCoefficient,
  groupBookings,
  isDepartureInFuture,
  isFull,
  rideActions,
  ridesToClose,
  ridesWithPendingRequests,
  splitDriverRides,
} from './myRidesModel';

function ride(overrides: Partial<Ride> = {}): Ride {
  return {
    id: 'r1',
    driverId: 'd',
    driverName: 'Jean D.',
    driverInitials: 'JD',
    vehicleLabel: null,
    departure: { label: 'Thonon', city: 'Thonon', location: { lat: 46.37, lng: 6.48 } },
    destination: { label: 'MJS', city: 'Annemasse', location: { lat: 46.19, lng: 6.24 }, isMjs: true },
    departureAt: new Date('2026-10-08T05:30:00Z'),
    dayKey: '2026-10-08',
    seatsTotal: 3,
    seatsTaken: 0,
    pendingCount: 0,
    snapshot: {
      fuelPriceUsedCents: 200,
      workingDaysUsed: 228,
      annualParkingCostUsedCents: 120000,
      parkingCapApplied: false,
      consumptionUsed: 6.5,
      roadDistanceKm: 32,
      tollUsedCents: 250,
      fuelCostCents: 416,
      parkingDailyCostCents: 526,
      calculatedTripCostCents: 1200,
      rounding: 'CENT',
      distanceSource: 'ROUTING',
    },
    status: 'OPEN',
    recurrenceGroupId: null,
    finalShares: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

function booking(id: string, overrides: Partial<Booking> = {}): Booking {
  return {
    id,
    rideId: 'r1',
    driverId: 'd',
    passengerId: id,
    passengerName: id,
    passengerInitials: id.slice(0, 2).toUpperCase(),
    passengerCity: 'Thonon',
    distanceToDepartureKm: 1,
    coefficient: 1,
    coefficientBasis: 'HOME',
    status: 'PENDING',
    createdAt: new Date('2026-10-02T00:00:00Z'),
    decidedAt: null,
    ...overrides,
  };
}

describe('groupBookings', () => {
  it('répartit et trie par statut', () => {
    const g = groupBookings([
      booking('zoé', { status: 'CONFIRMED' }),
      booking('p2', { createdAt: new Date('2026-10-03') }),
      booking('p1', { createdAt: new Date('2026-10-01') }),
      booking('ana', { status: 'CONFIRMED' }),
      booking('x', { status: 'REJECTED', decidedAt: new Date('2026-10-04') }),
      booking('y', { status: 'CANCELLED', decidedAt: new Date('2026-10-05') }),
    ]);
    expect(g.pending.map((b) => b.id)).toEqual(['p1', 'p2']);
    expect(g.confirmed.map((b) => b.id)).toEqual(['ana', 'zoé']);
    expect(g.closed.map((b) => b.id)).toEqual(['y', 'x']);
  });
});

describe('bookingShare', () => {
  it('demande en attente : part estimée avec seatsTaken + 1', () => {
    const r = ride({ seatsTaken: 1 });
    expect(bookingShare(r, booking('p', { coefficient: 1 }))).toEqual({ cents: 600, kind: 'estimated', label: 'Part si acceptée' });
  });
  it('passager confirmé : coût / confirmés × coefficient', () => {
    const r = ride({ seatsTaken: 3 });
    expect(bookingShare(r, booking('c', { status: 'CONFIRMED', coefficient: 0.5 }))?.cents).toBe(200);
  });
  it('trajet clôturé : part figée', () => {
    const r = ride({ status: 'COMPLETED', finalShares: { c: 412 } });
    expect(bookingShare(r, booking('c', { status: 'CONFIRMED' }))).toEqual({ cents: 412, kind: 'final', label: 'Part finale' });
    expect(bookingShare(r, booking('other', { status: 'CANCELLED' }))).toBeNull();
  });
  it('refusée ou trajet annulé : pas de part', () => {
    expect(bookingShare(ride(), booking('x', { status: 'REJECTED' }))).toBeNull();
    expect(bookingShare(ride({ status: 'CANCELLED' }), booking('x'))).toBeNull();
  });
  it('pas de division par zéro si seatsTaken est incohérent', () => {
    expect(bookingShare(ride({ seatsTaken: 0 }), booking('c', { status: 'CONFIRMED' }))?.cents).toBe(1200);
  });
});

describe('états du trajet', () => {
  it('complet / départ futur / actions', () => {
    expect(isFull(ride({ seatsTaken: 3 }))).toBe(true);
    expect(isFull(ride({ seatsTaken: 2 }))).toBe(false);
    const now = new Date('2026-10-07T12:00:00Z');
    expect(isDepartureInFuture(ride(), now)).toBe(true);
    expect(isDepartureInFuture(ride({ departureAt: new Date('2026-10-07T05:00:00Z') }), now)).toBe(false);
    expect(rideActions(ride()).canComplete).toBe(true);
    expect(rideActions(ride({ status: 'COMPLETED' }))).toEqual({ canDecide: false, canEditToll: false, canCancel: false, canComplete: false });
  });
});

describe('listes', () => {
  it('trajets avec demandes en attente, dédoublonnés et triés', () => {
    const a = ride({ id: 'a', pendingCount: 1, departureAt: new Date('2026-10-10') });
    const b = ride({ id: 'b', pendingCount: 2, departureAt: new Date('2026-10-09') });
    const c = ride({ id: 'c', pendingCount: 0 });
    const d = ride({ id: 'd', pendingCount: 1, status: 'CANCELLED' });
    expect(ridesWithPendingRequests([a, c], [b, a, d]).map((r) => r.id)).toEqual(['b', 'a']);
  });
  it('trajets passés encore ouverts', () => {
    const now = new Date('2026-10-07T12:00:00Z');
    const past = ride({ id: 'p', departureAt: new Date('2026-10-06') });
    const done = ride({ id: 'q', departureAt: new Date('2026-10-06'), status: 'COMPLETED' });
    expect(ridesToClose([past, done, ride()], now).map((r) => r.id)).toEqual(['p']);
  });
  it('À venir = OPEN seulement ; terminés/annulés en avance → historique en tête', () => {
    const open = ride({ id: 'o', departureAt: new Date('2026-10-12') });
    const doneEarly = ride({ id: 'd', status: 'COMPLETED', departureAt: new Date('2026-10-10') });
    const cancelled = ride({ id: 'c', status: 'CANCELLED', departureAt: new Date('2026-10-14') });
    const past = ride({ id: 'p', departureAt: new Date('2026-10-01'), status: 'COMPLETED' });
    const { upcoming, history } = splitDriverRides([doneEarly, open, cancelled], [past]);
    expect(upcoming.map((r) => r.id)).toEqual(['o']);
    expect(history.map((r) => r.id)).toEqual(['c', 'd', 'p']);
  });
  it('pagination sans doublon', () => {
    expect(appendUnique([{ id: '1' }, { id: '2' }], [{ id: '2' }, { id: '3' }]).map((x) => x.id)).toEqual(['1', '2', '3']);
  });
});

describe('parts finales', () => {
  it('associe les parts aux passagers et totalise', () => {
    const r = ride({ status: 'COMPLETED', finalShares: { b2: 300, b1: 600 } });
    const { lines, totalCents } = finalShareLines(r, [booking('b1', { passengerName: 'Zoé' }), booking('b2', { passengerName: 'Ana' })]);
    expect(lines.map((l) => [l.passengerName, l.cents])).toEqual([
      ['Ana', 300],
      ['Zoé', 600],
    ]);
    expect(totalCents).toBe(900);
  });
  it('aucune part si pas de passager', () => {
    expect(finalShareLines(ride({ status: 'COMPLETED', finalShares: {} }), []).totalCents).toBe(0);
  });
  it('formate le coefficient', () => {
    expect(formatCoefficient(0.5)).toBe('0,50');
  });
});

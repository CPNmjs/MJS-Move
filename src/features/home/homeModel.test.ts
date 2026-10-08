import { describe, expect, it } from 'vitest';
import { makeBooking, makeRide } from '@/domain/pricing/testFixtures';
import type { RideSearchResult } from '@/services/contracts';
import { greeting, isDriverUser, meetingPassengerIds, pickNearbyRides, pickNextTrip, relativeDeparture } from './homeModel';

describe('isDriverUser', () => {
  it('passager sans véhicule ni trajet → false', () => {
    expect(isDriverUser({ consumptionLPer100: null, hasPublishedRides: false })).toBe(false);
    expect(isDriverUser({ consumptionLPer100: 0, hasPublishedRides: false, pendingRequests: 0 })).toBe(false);
  });
  it('consommation renseignée, trajet publié ou demandes en attente → true', () => {
    expect(isDriverUser({ consumptionLPer100: 6.5, hasPublishedRides: false })).toBe(true);
    expect(isDriverUser({ consumptionLPer100: null, hasPublishedRides: true })).toBe(true);
    expect(isDriverUser({ consumptionLPer100: null, hasPublishedRides: false, pendingRequests: 2 })).toBe(true);
  });
});

const NOW = new Date('2026-10-07T08:00:00Z'); // 10:00 à Paris

describe('pickNextTrip', () => {
  const soon = makeRide({ id: 'soon', departureAt: new Date('2026-10-07T15:00:00Z') });
  const later = makeRide({ id: 'later', departureAt: new Date('2026-10-09T06:00:00Z') });

  it('aucun trajet → null', () => {
    expect(pickNextTrip([], [], NOW)).toBeNull();
  });
  it('choisit le plus proche, passager ou conducteur', () => {
    const asDriver = [{ ...later, driverId: 'me' }];
    const asPassenger = [{ booking: makeBooking('b', { status: 'PENDING', rideId: 'soon' }), ride: soon }];
    const next = pickNextTrip(asPassenger, asDriver, NOW);
    expect(next?.role).toBe('passenger');
    expect(next?.ride.id).toBe('soon');

    const next2 = pickNextTrip([{ booking: makeBooking('b'), ride: later }], [soon], NOW);
    expect(next2?.role).toBe('driver');
    expect(next2?.ride.id).toBe('soon');
  });
  it('ignore les demandes refusées/annulées, les trajets non ouverts et passés', () => {
    const past = makeRide({ id: 'past', departureAt: new Date('2026-10-07T07:00:00Z') });
    const cancelled = makeRide({ id: 'c', status: 'CANCELLED', departureAt: soon.departureAt });
    const next = pickNextTrip(
      [
        { booking: makeBooking('r', { status: 'REJECTED' }), ride: soon },
        { booking: makeBooking('x', { status: 'CANCELLED' }), ride: soon },
        { booking: makeBooking('p'), ride: past },
      ],
      [cancelled, later],
      NOW,
    );
    expect(next?.role).toBe('driver');
    expect(next?.ride.id).toBe('later');
  });
});

describe('pickNearbyRides', () => {
  const result = (id: string, overrides: Partial<RideSearchResult> = {}, seatsTaken = 0): RideSearchResult => ({
    ride: makeRide({ id, seatsTaken }),
    distanceKm: 1,
    coefficient: 1,
    estimatedShareCents: 100,
    myBooking: null,
    ...overrides,
  });

  it('garde l’ordre du service et limite au nombre demandé', () => {
    const out = pickNearbyRides([result('a'), result('b'), result('c'), result('d')], 3);
    expect(out.map((r) => r.ride.id)).toEqual(['a', 'b', 'c']);
  });
  it('exclut les trajets complets (sauf si j’y ai une demande) et mes refus', () => {
    const out = pickNearbyRides([
      result('full', {}, 3),
      result('mine-full', { myBooking: makeBooking('m', { status: 'CONFIRMED' }) }, 3),
      result('rejected', { myBooking: makeBooking('r', { status: 'REJECTED' }) }),
      result('ok'),
    ]);
    expect(out.map((r) => r.ride.id)).toEqual(['mine-full', 'ok']);
  });
});

describe('greeting', () => {
  it('Bonjour en journée, Bonsoir le soir (heure de Paris)', () => {
    expect(greeting('Claire', NOW)).toBe('Bonjour Claire');
    expect(greeting('Claire', new Date('2026-10-07T17:30:00Z'))).toBe('Bonsoir Claire'); // 19:30
    expect(greeting('  ', NOW)).toBe('Bonjour');
  });
});

describe('relativeDeparture', () => {
  it('minutes, heures, demain, jours', () => {
    expect(relativeDeparture(new Date('2026-10-07T08:25:00Z'), NOW)).toBe('dans 25 min');
    expect(relativeDeparture(new Date('2026-10-07T11:00:00Z'), NOW)).toBe('dans 3 h');
    expect(relativeDeparture(new Date('2026-10-08T06:00:00Z'), NOW)).toBe('demain');
    expect(relativeDeparture(new Date('2026-10-11T06:00:00Z'), NOW)).toBe('dans 4 jours');
    expect(relativeDeparture(new Date('2026-10-07T07:00:00Z'), NOW)).toBe('maintenant');
  });
});

describe('meetingPassengerIds', () => {
  const ride = makeRide({ id: 'r' });
  it('aucun trajet → aucun passager', () => {
    expect(meetingPassengerIds(null, 'me', undefined)).toEqual([]);
  });
  it('passager → moi', () => {
    expect(meetingPassengerIds({ role: 'passenger', ride, booking: makeBooking('b') }, 'me', undefined)).toEqual(['me']);
  });
  it('conducteur → passagers confirmés seulement (vide tant que non chargé)', () => {
    const trip = { role: 'driver' as const, ride };
    expect(meetingPassengerIds(trip, 'me', undefined)).toEqual([]);
    const bookings = [
      makeBooking('a', { status: 'CONFIRMED', passengerId: 'pa' }),
      makeBooking('b', { status: 'PENDING', passengerId: 'pb' }),
      makeBooking('c', { status: 'CONFIRMED', passengerId: 'pc' }),
    ];
    expect(meetingPassengerIds(trip, 'me', bookings)).toEqual(['pa', 'pc']);
  });
});
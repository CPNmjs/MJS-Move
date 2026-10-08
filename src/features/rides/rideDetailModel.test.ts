import { describe, expect, it } from 'vitest';
import { makeBooking, makeRide } from '@/domain/pricing/testFixtures';
import { AppError } from '@/services/contracts';
import {
  bookingErrorMessage,
  canCancelBooking,
  isStaleBookingError,
  passengerPricing,
  passengerRideState,
  seatsLeft,
} from './rideDetailModel';

const BEFORE = new Date('2026-10-07T08:00:00Z'); // avant le départ (2026-10-08T06:30Z)
const AFTER = new Date('2026-10-09T08:00:00Z');

describe('passengerRideState', () => {
  it('demande possible sur un trajet ouvert avec des places', () => {
    expect(passengerRideState(makeRide(), null, BEFORE)).toBe('CAN_REQUEST');
  });
  it('suit le statut de ma demande', () => {
    const ride = makeRide();
    expect(passengerRideState(ride, makeBooking('b', { status: 'PENDING' }), BEFORE)).toBe('PENDING');
    expect(passengerRideState(ride, makeBooking('b', { status: 'CONFIRMED' }), BEFORE)).toBe('CONFIRMED');
    expect(passengerRideState(ride, makeBooking('b', { status: 'REJECTED' }), BEFORE)).toBe('REJECTED');
  });
  it('une demande annulée permet de redemander', () => {
    expect(passengerRideState(makeRide(), makeBooking('b', { status: 'CANCELLED' }), BEFORE)).toBe('CAN_REQUEST');
  });
  it('complet, parti, terminé, annulé', () => {
    expect(passengerRideState(makeRide({ seatsTaken: 3 }), null, BEFORE)).toBe('FULL');
    expect(passengerRideState(makeRide(), null, AFTER)).toBe('DEPARTED');
    expect(passengerRideState(makeRide({ status: 'COMPLETED' }), makeBooking('b'), AFTER)).toBe('COMPLETED');
    expect(passengerRideState(makeRide({ status: 'CANCELLED' }), makeBooking('b'), BEFORE)).toBe('CANCELLED');
  });
  it('une place confirmée reste confirmée même si le trajet est complet', () => {
    expect(passengerRideState(makeRide({ seatsTaken: 3 }), makeBooking('b'), BEFORE)).toBe('CONFIRMED');
  });
});

describe('seatsLeft / canCancelBooking', () => {
  it('places restantes jamais négatives', () => {
    expect(seatsLeft({ seatsTotal: 3, seatsTaken: 1 })).toBe(2);
    expect(seatsLeft({ seatsTotal: 2, seatsTaken: 5 })).toBe(0);
  });
  it('annulation possible seulement pour une demande active sur un trajet ouvert', () => {
    expect(canCancelBooking(makeRide(), makeBooking('b', { status: 'PENDING' }))).toBe(true);
    expect(canCancelBooking(makeRide(), makeBooking('b', { status: 'CONFIRMED' }))).toBe(true);
    expect(canCancelBooking(makeRide(), makeBooking('b', { status: 'REJECTED' }))).toBe(false);
    expect(canCancelBooking(makeRide(), null)).toBe(false);
    expect(canCancelBooking(makeRide({ status: 'COMPLETED' }), makeBooking('b'))).toBe(false);
  });
});

describe('passengerPricing', () => {
  it('sans demande : estimation comme nouveau passager (seatsTaken + 1)', () => {
    const ride = makeRide({ seatsTaken: 1 });
    // Domicile au point de départ du conducteur → coefficient 1.
    const p = passengerPricing(ride, null, ride.departure.location);
    expect(p.coefficient).toBe(1);
    expect(p.passengers).toBe(2);
    expect(p.shareCents).toBe(596); // 1192 / 2
    expect(p.kind).toBe('estimated');
    expect(p.distanceToDepartureKm).toBe(0);
  });
  it('pris en route : coefficient < 1 calculé depuis le domicile', () => {
    const ride = makeRide();
    const midway = {
      lat: (ride.departure.location.lat + ride.destination.location.lat) / 2,
      lng: (ride.departure.location.lng + ride.destination.location.lng) / 2,
    };
    const p = passengerPricing(ride, null, midway);
    expect(p.coefficient).toBeGreaterThan(0.45);
    expect(p.coefficient).toBeLessThan(0.55);
    expect(p.shareCents).toBeLessThan(1192);
    expect(p.distanceToDepartureKm).toBeGreaterThan(0);
  });
  it('place confirmée : part sur les passagers confirmés, coefficient de la demande', () => {
    const ride = makeRide({ seatsTaken: 2 });
    const p = passengerPricing(ride, makeBooking('b', { status: 'CONFIRMED', coefficient: 0.5 }), ride.departure.location);
    expect(p.coefficient).toBe(0.5);
    expect(p.passengers).toBe(2);
    expect(p.shareCents).toBe(298); // 1192 / 2 × 0,5
  });
  it('demande en attente : estimation (confirmés + 1) avec le coefficient enregistré', () => {
    const ride = makeRide({ seatsTaken: 1 });
    const p = passengerPricing(ride, makeBooking('b', { status: 'PENDING', coefficient: 1 }), null);
    expect(p.passengers).toBe(2);
    expect(p.shareCents).toBe(596);
    expect(p.distanceToDepartureKm).toBe(1); // repli sur la demande
  });
  it('trajet clôturé : part finale figée', () => {
    const ride = makeRide({ status: 'COMPLETED', seatsTaken: 2, finalShares: { b: 400, c: 300 } });
    const p = passengerPricing(ride, makeBooking('b'), null);
    expect(p.kind).toBe('final');
    expect(p.shareCents).toBe(400);
    expect(p.passengers).toBe(2);
  });
  it('domicile inconnu et pas de demande : coefficient 1 (estimation haute)', () => {
    const p = passengerPricing(makeRide(), null, null);
    expect(p.coefficient).toBe(1);
    expect(p.distanceToDepartureKm).toBeNull();
    expect(p.shareCents).toBe(1192);
  });
});

describe('erreurs de réservation', () => {
  it('messages explicites pour RIDE_FULL / ALREADY_REQUESTED / RIDE_NOT_OPEN', () => {
    expect(bookingErrorMessage(new AppError('RIDE_FULL', 'x'))).toMatch(/plus de place/);
    expect(bookingErrorMessage(new AppError('ALREADY_REQUESTED', 'x'))).toMatch(/déjà une demande/);
    expect(bookingErrorMessage(new AppError('RIDE_NOT_OPEN', 'x'))).toMatch(/plus ouvert/);
  });
  it('null pour les autres erreurs', () => {
    expect(bookingErrorMessage(new AppError('NETWORK', 'x'))).toBeNull();
    expect(bookingErrorMessage(new Error('boom'))).toBeNull();
  });
  it('erreurs qui imposent un rechargement', () => {
    expect(isStaleBookingError(new AppError('RIDE_FULL', 'x'))).toBe(true);
    expect(isStaleBookingError(new AppError('NETWORK', 'x'))).toBe(false);
    expect(isStaleBookingError('x')).toBe(false);
  });
});

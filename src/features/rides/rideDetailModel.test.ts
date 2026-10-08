import { describe, expect, it } from 'vitest';
import { makeBooking, makeRide } from '@/domain/pricing/testFixtures';
import { AppError } from '@/services/contracts';
import type { Booking } from '@/domain/types';
import {
  bookingCoefficientBasis,
  bookingErrorMessage,
  canCancelBooking,
  coefficientBasisText,
  formatCoefficientPercent,
  isStaleBookingError,
  listedShareCents,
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

describe('passengerPricing — base du coefficient (domicile / point de RDV convenu)', () => {
  const ride = makeRide({ seatsTaken: 1 });
  const midway = {
    lat: (ride.departure.location.lat + ride.destination.location.lat) / 2,
    lng: (ride.departure.location.lng + ride.destination.location.lng) / 2,
  };
  const agreed = { label: 'Gare de Bons', location: midway };

  it('avec réservation : coefficient de MA réservation, jamais recalculé depuis le domicile', () => {
    const b = makeBooking('b', { status: 'PENDING', coefficient: 0.4, coefficientBasis: 'MEETING_POINT' });
    const p = passengerPricing(ride, b, ride.departure.location, agreed);
    expect(p.coefficient).toBe(0.4);
    expect(p.basis).toBe('MEETING_POINT');
    expect(p.pickupLabel).toBe('Gare de Bons');
    expect(p.shareCents).toBe(238); // 1192 / 2 × 0,4
    expect(p.pickupToDestinationKm).toBeGreaterThan(0);
  });
  it('réservation basée domicile : base HOME, distance restante depuis le domicile', () => {
    const p = passengerPricing(ride, makeBooking('b', { coefficient: 1, coefficientBasis: 'HOME' }), ride.departure.location, agreed);
    expect(p.basis).toBe('HOME');
    expect(p.pickupLabel).toBeNull();
    expect(p.coefficient).toBe(1);
  });
  it('ancien doc sans coefficientBasis → domicile', () => {
    const legacy = { ...makeBooking('b'), coefficientBasis: undefined } as unknown as Booking;
    expect(bookingCoefficientBasis(legacy)).toBe('HOME');
    expect(passengerPricing(ride, legacy, null).basis).toBe('HOME');
  });
  it('sans réservation mais point convenu : estimation depuis le point', () => {
    const p = passengerPricing(ride, null, ride.departure.location, agreed);
    expect(p.basis).toBe('MEETING_POINT');
    expect(p.coefficient).toBeGreaterThan(0.45);
    expect(p.coefficient).toBeLessThan(0.55);
    expect(p.shareCents).toBeLessThan(596);
    expect(p.distanceToDepartureKm).toBe(0); // reste la distance domicile → départ
  });
  it('sans réservation ni point : depuis le domicile', () => {
    const p = passengerPricing(ride, null, midway, null);
    expect(p.basis).toBe('HOME');
    expect(p.pickupToDestinationKm).toBeGreaterThan(0);
  });
  it('libellés et pourcentage', () => {
    expect(coefficientBasisText('MEETING_POINT', 'Gare de Bons')).toBe('Calculée depuis le point de RDV convenu (Gare de Bons)');
    expect(coefficientBasisText('MEETING_POINT', null)).toBe('Calculée depuis le point de RDV convenu');
    expect(coefficientBasisText('HOME', 'ignoré')).toBe('Calculée depuis votre domicile');
    expect(formatCoefficientPercent(0.754)).toBe('75 %');
    expect(formatCoefficientPercent(1.2)).toBe('100 %');
    expect(formatCoefficientPercent(Number.NaN)).toBe('0 %');
  });
});

describe('listedShareCents', () => {
  const ride = makeRide({ seatsTaken: 1 });
  it('demande active : part selon le coefficient de ma réservation', () => {
    const myBooking = makeBooking('b', { status: 'PENDING', coefficient: 0.5, coefficientBasis: 'MEETING_POINT' });
    expect(listedShareCents({ ride, estimatedShareCents: 596, myBooking })).toBe(298);
  });
  it('pas de demande active : estimation du service', () => {
    expect(listedShareCents({ ride, estimatedShareCents: 596, myBooking: null })).toBe(596);
    const rejected = makeBooking('b', { status: 'REJECTED', coefficient: 0.5 });
    expect(listedShareCents({ ride, estimatedShareCents: 596, myBooking: rejected })).toBe(596);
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

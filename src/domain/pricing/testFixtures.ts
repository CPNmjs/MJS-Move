/** Fixtures partagées par les tests du module pricing (non exporté par index.ts). */
import type { AppSettings, Booking, Ride, RideSnapshot } from '../types';

export const settingsFixture: AppSettings = {
  mjsAddress: {
    label: 'MJS',
    city: 'Annemasse',
    postcode: '74100',
    location: { lat: 46.19, lng: 6.24 },
  },
  fuelPricePerLiterCents: 200,
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'COMPUTED',
  workingDaysManual: 228,
  rounding: 'CENT',
  includeParking: true,
  includeToll: true,
  maxAnnualParkingCostCents: null,
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  updatedBy: 'admin',
};

export function makeSnapshot(overrides: Partial<RideSnapshot> = {}): RideSnapshot {
  return {
    fuelPriceUsedCents: 200,
    workingDaysUsed: 228,
    annualParkingCostUsedCents: 120_000,
    parkingCapApplied: false,
    consumptionUsed: 6.5,
    roadDistanceKm: 32,
    tollUsedCents: 250,
    fuelCostCents: 416,
    parkingDailyCostCents: 526,
    calculatedTripCostCents: 1192,
    rounding: 'CENT',
    distanceSource: 'ROUTING',
    ...overrides,
  };
}

export function makeRide(overrides: Partial<Ride> = {}): Ride {
  return {
    id: 'ride1',
    driverId: 'driver',
    driverName: 'Jean D.',
    driverInitials: 'JD',
    vehicleLabel: null,
    departure: { label: 'Départ', city: 'Thonon', location: { lat: 46.37, lng: 6.48 } },
    destination: { label: 'MJS', city: 'Annemasse', location: { lat: 46.19, lng: 6.24 }, isMjs: true },
    departureAt: new Date('2026-10-08T06:30:00Z'),
    dayKey: '2026-10-08',
    seatsTotal: 3,
    seatsTaken: 0,
    pendingCount: 0,
    snapshot: makeSnapshot(),
    status: 'OPEN',
    recurrenceGroupId: null,
    finalShares: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

export function makeBooking(id: string, overrides: Partial<Booking> = {}): Booking {
  return {
    id,
    rideId: 'ride1',
    driverId: 'driver',
    passengerId: id,
    passengerName: 'Passager',
    passengerInitials: 'PP',
    passengerCity: 'Thonon',
    distanceToDepartureKm: 1,
    coefficient: 1,
    coefficientBasis: 'HOME',
    status: 'CONFIRMED',
    createdAt: new Date('2026-10-01T00:00:00Z'),
    decidedAt: null,
    ...overrides,
  };
}

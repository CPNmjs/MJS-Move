import { describe, expect, it } from 'vitest';
import type { Address, AppSettings } from '@/domain/types';
import { MAX_OCCURRENCES, toDayKey } from '@/domain/recurrence';
import {
  addDays,
  buildDraft,
  computeDepartureDates,
  createInitialOfferState,
  defaultSeats,
  isValidDayKey,
  maxSeatsFor,
  offerReducer,
  previewSnapshot,
  routeKey,
  snapshotWarnings,
  validateStep,
  type OfferAction,
  type OfferState,
} from './offerWizard';

const HOME: Address = { label: '1 rue A 74100 Annemasse', city: 'Annemasse', postcode: '74100', location: { lat: 46.193, lng: 6.234 } };
const MJS: Address = { label: 'MJS, Genève', city: 'Plan-les-Ouates', postcode: '1228', location: { lat: 46.168, lng: 6.116 } };
const RELAY: Address = { label: 'P+R Etrembières', city: 'Étrembières', postcode: '74100', location: { lat: 46.178, lng: 6.226 } };

// Mercredi 7 octobre 2026, 10:00 à Paris.
const NOW = new Date('2026-10-07T08:00:00Z');

const SETTINGS: Pick<
  AppSettings,
  | 'fuelPricePerLiterCents'
  | 'weeksPerYear'
  | 'daysPerWeek'
  | 'vacationWeeks'
  | 'extraDaysOff'
  | 'workingDaysMode'
  | 'workingDaysManual'
  | 'rounding'
  | 'includeParking'
  | 'includeToll'
  | 'maxAnnualParkingCostCents'
> = {
  fuelPricePerLiterCents: 200,
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'MANUAL',
  workingDaysManual: 228,
  rounding: 'CENT',
  includeParking: true,
  includeToll: true,
  maxAnnualParkingCostCents: 240_000,
};

function init(overrides: Partial<Parameters<typeof createInitialOfferState>[0]> = {}): OfferState {
  return createInitialOfferState({ homeAddress: HOME, lastTollCents: 250, maxPassengers: 4, now: NOW, ...overrides });
}

function run(state: OfferState, ...actions: OfferAction[]): OfferState {
  return actions.reduce(offerReducer, state);
}

function complete(): OfferState {
  let s = run(init(), { type: 'mjsLoaded', address: MJS });
  const key = routeKey(s.departure, s.destination);
  if (!key) throw new Error('route key');
  s = run(s, { type: 'routeResolved', key, km: 32, source: 'ROUTING' });
  return s;
}

describe('utilitaires calendaires', () => {
  it('valide les clés de jour', () => {
    expect(isValidDayKey('2026-10-07')).toBe(true);
    expect(isValidDayKey('2026-02-30')).toBe(false);
    expect(isValidDayKey('07/10/2026')).toBe(false);
  });
  it('ajoute des jours en franchissant les mois', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('état initial (pré-remplissage §62)', () => {
  it('part du domicile, MJS, péage mémorisé et capacité du véhicule', () => {
    const s = init();
    expect(s.departure).toBe(HOME);
    expect(s.departureKind).toBe('HOME');
    expect(s.destinationKind).toBe('MJS');
    expect(s.tollCents).toBe(250);
    expect(s.seats).toBe(4);
    expect(s.schedule.date).toBe('2026-10-08');
    expect(s.step).toBe(0);
  });
  it('valeurs par défaut sans profil complet', () => {
    const s = init({ homeAddress: null, lastTollCents: null, maxPassengers: null });
    expect(s.departure).toBeNull();
    expect(s.departureKind).toBe('OTHER');
    expect(s.tollCents).toBe(0);
    expect(s.seats).toBe(3);
  });
  it('borne les places', () => {
    expect(defaultSeats(12)).toBe(8);
    expect(defaultSeats(0)).toBe(3);
    expect(maxSeatsFor(null)).toBe(8);
    expect(maxSeatsFor(2)).toBe(2);
  });
});

describe('départ / destination', () => {
  it("l'adresse MJS chargée devient la destination", () => {
    const s = run(init(), { type: 'mjsLoaded', address: MJS });
    expect(s.destination).toBe(MJS);
    expect(validateStep(s, 1, NOW)).toBeNull();
  });
  it('le départ reste modifiable (parking relais) et réinitialise la distance', () => {
    const s = complete();
    expect(s.route.status).toBe('ready');
    const changed = run(s, { type: 'setDepartureKind', kind: 'PARK_AND_RIDE', homeAddress: HOME });
    expect(changed.departure).toBeNull();
    expect(changed.route.status).toBe('idle');
    expect(validateStep(changed, 0, NOW)).not.toBeNull();
    const relay = run(changed, { type: 'setDeparture', address: RELAY });
    expect(validateStep(relay, 0, NOW)).toBeNull();
    const back = run(relay, { type: 'setDepartureKind', kind: 'HOME', homeAddress: HOME });
    expect(back.departure).toBe(HOME);
  });
  it('autre destination puis retour à MJS', () => {
    let s = run(init(), { type: 'mjsLoaded', address: MJS }, { type: 'setDestinationKind', kind: 'OTHER' });
    expect(s.destination).toBeNull();
    expect(validateStep(s, 1, NOW)).toMatch(/destination/i);
    s = run(s, { type: 'setDestinationKind', kind: 'MJS' });
    expect(s.destination).toBe(MJS);
  });
  it('refuse une destination identique au départ', () => {
    const s = run(init(), { type: 'setDestinationKind', kind: 'OTHER' }, { type: 'setDestination', address: HOME });
    expect(validateStep(s, 1, NOW)).toMatch(/identique/);
  });
  it('ignore un résultat de distance obsolète', () => {
    const s = run(init(), { type: 'mjsLoaded', address: MJS });
    const staleKey = routeKey(RELAY, MJS) ?? '';
    const after = run(s, { type: 'routeResolved', key: staleKey, km: 10, source: 'ROUTING' });
    expect(after.route.status).toBe('idle');
  });
});

describe('planification → dates', () => {
  it('trajet unique dans le futur', () => {
    const { dates } = computeDepartureDates({ ...init().schedule, mode: 'ONCE', date: '2026-10-08', time: '07:10' }, NOW);
    expect(dates).toHaveLength(1);
    expect(dates[0]?.toISOString()).toBe('2026-10-08T05:10:00.000Z');
  });
  it('trajet unique dans le passé → invalide', () => {
    const s = run(init(), { type: 'setSchedule', patch: { date: '2026-10-07', time: '09:00' } });
    expect(validateStep(s, 2, NOW)).toMatch(/futur/);
  });
  it('récurrence Lu-Ve sur deux semaines', () => {
    const { dates, truncated } = computeDepartureDates(
      { mode: 'RECURRING', date: '', time: '07:10', weekdays: [1, 2, 3, 4, 5], startDate: '2026-10-12', endDate: '2026-10-23' },
      NOW,
    );
    expect(dates).toHaveLength(10);
    expect(truncated).toBe(false);
    expect(dates.map(toDayKey)).toContain('2026-10-12');
    expect(dates.map(toDayKey)).not.toContain('2026-10-17');
  });
  it('gère le passage à l’heure d’hiver (25 oct. 2026)', () => {
    const { dates } = computeDepartureDates(
      { mode: 'RECURRING', date: '', time: '07:10', weekdays: [5, 1], startDate: '2026-10-23', endDate: '2026-10-26' },
      NOW,
    );
    expect(dates.map((d) => d.toISOString())).toEqual(['2026-10-23T05:10:00.000Z', '2026-10-26T06:10:00.000Z']);
  });
  it('tronque au-delà de 60 occurrences', () => {
    const { dates, truncated } = computeDepartureDates(
      { mode: 'RECURRING', date: '', time: '07:10', weekdays: [1, 2, 3, 4, 5, 6, 7], startDate: '2026-10-08', endDate: '2027-03-01' },
      NOW,
    );
    expect(dates).toHaveLength(MAX_OCCURRENCES);
    expect(truncated).toBe(true);
  });
  it('exactement 60 occurrences → non tronqué', () => {
    const { dates, truncated } = computeDepartureDates(
      { mode: 'RECURRING', date: '', time: '07:10', weekdays: [1, 2, 3, 4, 5, 6, 7], startDate: '2026-10-08', endDate: addDays('2026-10-08', 59) },
      NOW,
    );
    expect(dates).toHaveLength(60);
    expect(truncated).toBe(false);
  });
  it('valide jours, période et heure', () => {
    const base = run(init(), { type: 'setSchedule', patch: { mode: 'RECURRING' } });
    expect(validateStep(base, 2, NOW)).toBeNull();
    const noDays = run(base, ...[1, 2, 3, 4, 5].map((day): OfferAction => ({ type: 'toggleWeekday', day })));
    expect(noDays.schedule.weekdays).toEqual([]);
    expect(validateStep(noDays, 2, NOW)).toMatch(/jour/);
    const reversed = run(base, { type: 'setSchedule', patch: { startDate: '2026-11-10', endDate: '2026-11-01' } });
    expect(validateStep(reversed, 2, NOW)).toMatch(/fin/);
    const badTime = run(base, { type: 'setSchedule', patch: { time: '25:00' } });
    expect(validateStep(badTime, 2, NOW)).toMatch(/heure/);
    const weekendOnly = run(base, { type: 'setSchedule', patch: { weekdays: [6], startDate: '2026-10-12', endDate: '2026-10-16' } });
    expect(validateStep(weekendOnly, 2, NOW)).toMatch(/Aucune occurrence/);
  });
});

describe('places et frais', () => {
  it('valide les places', () => {
    expect(validateStep(run(init(), { type: 'setSeats', seats: 0 }), 3, NOW)).not.toBeNull();
    expect(validateStep(run(init(), { type: 'setSeats', seats: null }), 3, NOW)).not.toBeNull();
    expect(validateStep(run(init(), { type: 'setSeats', seats: 9 }), 3, NOW)).not.toBeNull();
    expect(validateStep(run(init(), { type: 'setSeats', seats: 2 }), 3, NOW)).toBeNull();
  });
  it('refuse un péage négatif, accepte vide (= 0)', () => {
    expect(validateStep(run(init(), { type: 'setToll', cents: -1 }), 4, NOW)).not.toBeNull();
    expect(validateStep(run(init(), { type: 'setToll', cents: null }), 4, NOW)).toBeNull();
  });
});

describe('navigation', () => {
  it('bloque « suivant » tant que l’étape est invalide', () => {
    const s = init({ homeAddress: null });
    expect(run(s, { type: 'next', now: NOW }).step).toBe(0);
  });
  it('avance, revient et saute uniquement vers une étape franchie', () => {
    let s = complete();
    s = run(s, { type: 'next', now: NOW }, { type: 'next', now: NOW }, { type: 'next', now: NOW });
    expect(s.step).toBe(3);
    expect(run(s, { type: 'back' }).step).toBe(2);
    expect(run(s, { type: 'goTo', step: 0 }).step).toBe(0);
    expect(run(s, { type: 'goTo', step: 5 }).step).toBe(3);
    // L'état est conservé lors des retours.
    expect(run(s, { type: 'goTo', step: 0 }).tollCents).toBe(250);
  });
  it('le résumé exige une distance routière', () => {
    const s = run(init(), { type: 'mjsLoaded', address: MJS });
    expect(validateStep(s, 5, NOW)).toMatch(/distance/i);
    const key = routeKey(s.departure, s.destination) ?? '';
    expect(validateStep(run(s, { type: 'routeFailed', key }), 5, NOW)).toMatch(/Réessayez/);
    expect(run(s, { type: 'routeFailed', key }, { type: 'retryRoute' }).routeAttempt).toBe(1);
  });
});

describe('résumé et brouillon', () => {
  it('construit le snapshot via le module pricing', () => {
    const s = complete();
    const snap = previewSnapshot(s, SETTINGS, { consumptionLPer100: 6.5, annualParkingCostCents: 120000 });
    expect(snap?.fuelCostCents).toBe(416);
    expect(snap?.parkingDailyCostCents).toBe(526);
    expect(snap?.tollUsedCents).toBe(250);
    expect(snap?.calculatedTripCostCents).toBe(1192);
  });
  it('plafonne le parking déclaré au-delà du plafond MJS', () => {
    const vehicle = { consumptionLPer100: 6.5, annualParkingCostCents: 5_000_000 };
    const snap = previewSnapshot(complete(), SETTINGS, vehicle);
    expect(snap?.annualParkingCostUsedCents).toBe(240_000);
    expect(snap?.parkingCapApplied).toBe(true);
    expect(snap?.parkingDailyCostCents).toBe(1053);
    expect(snapshotWarnings(SETTINGS, vehicle)).toEqual(['PARKING_CAPPED']);
  });
  it('signale le parking manquant', () => {
    expect(snapshotWarnings(SETTINGS, { consumptionLPer100: 6.5, annualParkingCostCents: null })).toEqual(['PARKING_MISSING']);
  });
  it('produit le brouillon de publication', () => {
    const draft = buildDraft(complete(), NOW);
    expect(draft).not.toBeNull();
    expect(draft?.destinationIsMjs).toBe(true);
    expect(draft?.departureDates).toHaveLength(1);
    expect(draft?.roadDistanceKm).toBe(32);
    expect(draft?.seatsTotal).toBe(4);
    expect(draft?.tollCents).toBe(250);
  });
  it('pas de brouillon si incomplet', () => {
    expect(buildDraft(init(), NOW)).toBeNull();
  });
});

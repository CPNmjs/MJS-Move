import { describe, expect, it } from 'vitest';
import { makeBooking, makeRide } from '@/domain/pricing/testFixtures';
import { agreedPointChanged, bookingShare, coefficientMention } from './myRidesModel';

describe('coefficientMention (conducteur)', () => {
  it('point de RDV / domicile + pourcentage', () => {
    expect(coefficientMention(makeBooking('a', { coefficient: 0.75, coefficientBasis: 'MEETING_POINT' }))).toEqual({
      percent: '75 %',
      basis: 'depuis le point de RDV',
    });
    expect(coefficientMention(makeBooking('a', { coefficient: 1, coefficientBasis: 'HOME' }))).toEqual({
      percent: '100 %',
      basis: 'depuis le domicile',
    });
  });
  it('part estimée avec le coefficient propre à chaque passager', () => {
    const ride = makeRide({ seatsTaken: 2 });
    const a = bookingShare(ride, makeBooking('a', { coefficient: 0.5, coefficientBasis: 'MEETING_POINT' }));
    const b = bookingShare(ride, makeBooking('b', { coefficient: 1 }));
    expect(a?.cents).toBe(298);
    expect(b?.cents).toBe(596);
  });
});

describe('agreedPointChanged', () => {
  it('détecte un nouveau point accepté pour un passager connu', () => {
    expect(agreedPointChanged(new Map([['p', null]]), new Map([['p', 'm1']]))).toBe(true);
    expect(agreedPointChanged(new Map([['p', 'm1']]), new Map([['p', 'm2']]))).toBe(true);
  });
  it('ignore les passagers nouveaux et les cartes inchangées', () => {
    expect(agreedPointChanged(new Map(), new Map([['p', 'm1']]))).toBe(false);
    expect(agreedPointChanged(new Map([['p', 'm1']]), new Map([['p', 'm1'], ['q', 'm2']]))).toBe(false);
  });
});

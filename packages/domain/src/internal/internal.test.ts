/**
 * Internal trips (hielo and neveras): golden cases of
 * 03-DOMAIN-PLANNER-SPEC §4/§7 and the property suite of TDD §10
 * (unitarias de dominio con Vitest + fast-check).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { distance } from '../facility';
import { DOCK_CODES, type Facility } from '../types';
import { iceTrip, neverasTrip } from './internal';

/** Golden installation of 03-DOMAIN-PLANNER-SPEC §2. */
const SUPSA: Facility = {
  id: 'supsa',
  entry: 160,
  docks: { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 },
};

/** Arbitrary installation: data, not a constant (spec §2). */
const facilityArb = fc.record({
  id: fc.constant('gen'),
  entry: fc.nat({ max: 1000 }),
  docks: fc.record({
    A: fc.nat({ max: 1000 }),
    B: fc.nat({ max: 1000 }),
    C: fc.nat({ max: 1000 }),
    D: fc.nat({ max: 1000 }),
    E: fc.nat({ max: 1000 }),
    F: fc.nat({ max: 1000 }),
    G: fc.nat({ max: 1000 }),
  }),
});

describe('internal trips · golden cases (spec §7)', () => {
  it('hielo sin tiendas is C → F at 780 m', () => {
    const trip = iceTrip(SUPSA);
    expect(trip.order).toEqual(['C', 'F']);
    expect(trip.meters).toBe(780);
  });

  it('viaje de neveras is D → F at 860 m', () => {
    const trip = neverasTrip(SUPSA);
    expect(trip.order).toEqual(['D', 'F']);
    expect(trip.meters).toBe(860);
  });
});

describe('internal trips · route shape (spec §4)', () => {
  it('ice loads at C and leaves at F, in that order', () => {
    const trip = iceTrip(SUPSA);
    expect(trip.order.indexOf('C')).toBeLessThan(trip.order.indexOf('F'));
  });

  it('neveras starts at D, never passes through it again', () => {
    const trip = neverasTrip(SUPSA);
    expect(trip.order[0]).toBe('D');
    expect(trip.order.slice(1)).not.toContain('D');
  });

  it('no internal trip includes G', () => {
    expect(iceTrip(SUPSA).order).not.toContain('G');
    expect(neverasTrip(SUPSA).order).not.toContain('G');
  });

  it('internal trips only use dock codes of the installation', () => {
    for (const trip of [iceTrip(SUPSA), neverasTrip(SUPSA)]) {
      for (const dock of trip.order) {
        expect(DOCK_CODES).toContain(dock);
      }
    }
  });
});

describe('internal trips · properties (fast-check)', () => {
  it('reported meters equal distance(facility, order) for arbitrary facilities', () => {
    fc.assert(
      fc.property(facilityArb, (facility) => {
        for (const trip of [iceTrip(facility), neverasTrip(facility)]) {
          expect(trip.meters).toBe(distance(facility, trip.order));
        }
      }),
    );
  });

  it('internal trips never contain G, for arbitrary facilities', () => {
    fc.assert(
      fc.property(facilityArb, (facility) => {
        for (const trip of [iceTrip(facility), neverasTrip(facility)]) {
          expect(trip.order).not.toContain('G');
        }
      }),
    );
  });
});

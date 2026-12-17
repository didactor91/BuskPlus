/**
 * Distance tests: golden cases of 03-DOMAIN-PLANNER-SPEC §7 and the property
 * suite of TDD §10 (unitarias de dominio con Vitest + fast-check).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DOCK_CODES, type DockCode, type Facility } from '../types';
import { distance, dockDistance, pathDistance } from './distance';

/** Golden installation of 03-DOMAIN-PLANNER-SPEC §2. */
const SUPSA: Facility = {
  id: 'supsa',
  entry: 160,
  docks: { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 },
};

const dockArb = fc.constantFrom(...DOCK_CODES);
const orderArb = fc.array(dockArb, { maxLength: 16 });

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

describe('distance · golden cases (spec §7)', () => {
  it.each([
    ['order D,E,C,A,F,B,G (with empties)', ['D', 'E', 'C', 'A', 'F', 'B', 'G'], 1010],
    ['order D,A,E,F,B,G (with empties)', ['D', 'A', 'E', 'F', 'B', 'G'], 1420],
    ['order F,G (meat only, no empties)', ['F', 'G'], 690],
    ['order C,F (ice without stores: C → F)', ['C', 'F'], 780],
    ['order D,F (fridges trip: D → F)', ['D', 'F'], 860],
    ['order C,F,G (with ice and stores, no empties)', ['C', 'F', 'G'], 930],
  ])('%s → %i m', (_name, order, expected) => {
    expect(distance(SUPSA, order as DockCode[])).toBe(expected);
  });

  it('distance D → F is 430 m passing in front of A (spec §7)', () => {
    expect(dockDistance(SUPSA, 'D', 'F')).toBe(430);
    expect(dockDistance(SUPSA, 'F', 'D')).toBe(430);
  });
});

describe('distance · route shape', () => {
  it('starts at entry, visits the docks in order and returns to entry', () => {
    // entry → D → entry is 160 + 160.
    expect(distance(SUPSA, ['D'])).toBe(320);
    // entry → F → entry is 270 + 270.
    expect(distance(SUPSA, ['F'])).toBe(540);
  });

  it('an empty order walks nothing', () => {
    expect(distance(SUPSA, [])).toBe(0);
  });

  it('respects a custom start point', () => {
    // D → F → D, starting at the unload dock instead of the entry.
    expect(distance(SUPSA, ['F'], { start: SUPSA.docks.D })).toBe(860);
  });

  it('can skip the return leg', () => {
    expect(distance(SUPSA, ['F'], { roundTrip: false })).toBe(270);
    expect(distance(SUPSA, ['F'], { start: SUPSA.docks.D, roundTrip: false })).toBe(430);
  });

  it('rejects a dock without a position at runtime', () => {
    const broken = { ...SUPSA, docks: { ...SUPSA.docks, F: undefined } } as unknown as Facility;
    expect(() => distance(broken, ['F'])).toThrow(TypeError);
    expect(() => dockDistance(broken, 'F', 'D')).toThrow(TypeError);
  });
});

describe('pathDistance', () => {
  it('sums |pos_a − pos_b| between consecutive points (spec §2)', () => {
    expect(pathDistance([])).toBe(0);
    expect(pathDistance([160])).toBe(0);
    expect(pathDistance([0, 430])).toBe(430);
    expect(pathDistance([160, 0, 430, 160])).toBe(860);
  });

  it('is invariant under reversal', () => {
    expect(pathDistance([160, 40, 430, 90, 160])).toBe(pathDistance([160, 90, 430, 40, 160]));
  });
});

describe('distance · properties (TDD §10, fast-check)', () => {
  it('is deterministic: repeating the call does not change the result', () => {
    fc.assert(
      fc.property(facilityArb, orderArb, (facility, order) => {
        expect(distance(facility, order)).toBe(distance(facility, order));
      }),
    );
  });

  it('is symmetric: the pair distance is |pos_a − pos_b| in both directions', () => {
    fc.assert(
      fc.property(facilityArb, dockArb, dockArb, (facility, a, b) => {
        expect(dockDistance(facility, a, b)).toBe(dockDistance(facility, b, a));
      }),
    );
  });

  it('is symmetric: reversing the order keeps the round-trip meters', () => {
    fc.assert(
      fc.property(facilityArb, orderArb, (facility, order) => {
        expect(distance(facility, order)).toBe(distance(facility, [...order].reverse()));
      }),
    );
  });

  it('a single-dock order equals entry → dock → entry', () => {
    fc.assert(
      fc.property(facilityArb, dockArb, (facility, dock) => {
        expect(distance(facility, [dock])).toBe(
          2 * Math.abs(facility.entry - facility.docks[dock]),
        );
      }),
    );
  });

  it('never returns a negative number of meters', () => {
    fc.assert(
      fc.property(facilityArb, orderArb, (facility, order) => {
        expect(distance(facility, order)).toBeGreaterThanOrEqual(0);
      }),
    );
  });
});

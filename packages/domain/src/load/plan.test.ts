/**
 * planLoad tests: golden cases of 03-DOMAIN-PLANNER-SPEC §7 (functional case
 * included), the §5 rules and the §7 fast-check properties.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { docksFor, parseTrip } from '../parse';
import { distance } from '../facility';
import type { Facility, LoadType, PlanInput, StopInput } from '../types';
import { planLoad } from './plan';

/** Golden installation of 03-DOMAIN-PLANNER-SPEC §2. */
const SUPSA: Facility = {
  id: 'supsa',
  entry: 160,
  docks: { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 },
};

/** A stop with `n` carts on every dock its types need (the legacy default of 2 per needed dock). */
function stopWithCarts(id: string, types: readonly LoadType[], n: number): StopInput {
  const carts: StopInput['carts'] = {};
  for (const dock of docksFor(types)) carts[dock] = n;
  return { id, types: [...types], carts };
}

/** Total carts the planner will load for the given input (spec §4: docks come from the types). */
function cartTotal(input: PlanInput): number {
  return input.stops.reduce(
    (sum, stop) => sum + docksFor(stop.types).reduce((n, dock) => n + (stop.carts[dock] ?? 0), 0),
    0,
  );
}

describe('planLoad · caso funcional 17 + 48 (V) + A0 + 31 (T) (spec §7)', () => {
  const parsed = parseTrip('17 + 48 (V) + A0 + 31 (T)', ['17', '48', 'A0', '31']);
  const input: PlanInput = {
    facility: SUPSA,
    stops: parsed.stops.map((stop) => stopWithCarts(stop.id, stop.types, 2)),
  };

  it('needs docks A, B, C, E, F and distributes without blocked carts', () => {
    const result = planLoad(input);
    expect(result.blocked).toBe(0);
    expect(result.over).toBe(0);
    const used = [...new Set(result.columns.flat().map((cart) => cart.dock))].sort();
    expect(used).toEqual(['A', 'B', 'C', 'E', 'F']);
  });

  it('keeps the golden order, meters and balanced columns (±1, cincha de pared a pared)', () => {
    const result = planLoad(input);
    expect(result.order).toEqual(['D', 'F', 'A', 'B', 'C', 'E', 'G']);
    expect(result.meters).toBe(1130);
    expect(result.columns.map((column) => column.length)).toEqual([8, 8, 8]);
    // Column contents deep → door, legacy lcalc reference.
    expect(result.columns.map((column) => column.map((cart) => cart.stop).join(','))).toEqual([
      '4,4,4,4,4,4,4,4',
      '4,4,3,3,3,3,3,3',
      '3,3,3,3,2,2,1,1',
    ]);
    expect(result.columns[0]?.map((cart) => cart.storeId)).toEqual(Array(8).fill('31'));
  });

  it('reports the empties per stop with the shape of spec §6', () => {
    const result = planLoad(input);
    expect(result.emptyMoves).toBe(6);
    expect(result.deliverySteps).toEqual([
      { stop: 1, outFrom: [2], movedEmpties: 0, putEmpties: [[0, 2]] },
      { stop: 2, outFrom: [2], movedEmpties: 0, putEmpties: [[2, 2]] },
      {
        stop: 3,
        outFrom: [1, 2],
        movedEmpties: 2,
        putEmpties: [
          [1, 2],
          [2, 10],
        ],
      },
      {
        stop: 4,
        outFrom: [0, 1],
        movedEmpties: 4,
        putEmpties: [
          [0, 7],
          [1, 7],
        ],
      },
    ]);
  });

  it('without empties it skips D (first trip of a shift)', () => {
    const result = planLoad({ ...input, withEmpties: false });
    expect(result.order).toEqual(['F', 'A', 'B', 'C', 'E', 'G']);
    expect(result.meters).toBe(810);
    expect(result.blocked).toBe(0);
  });
});

describe('planLoad · casos dorados de distancia (spec §7)', () => {
  it('meat only, no empties: F, G → 690 m', () => {
    const input: PlanInput = {
      facility: SUPSA,
      stops: [{ id: '44', types: ['C'], carts: { F: 2 } }],
      withEmpties: false,
    };
    const result = planLoad(input);
    expect(result.order).toEqual(['F', 'G']);
    expect(result.meters).toBe(690);
    expect(result.deliverySteps).toEqual([
      {
        stop: 1,
        outFrom: [0, 1],
        movedEmpties: 0,
        putEmpties: [
          [0, 1],
          [1, 1],
        ],
      },
    ]);
  });

  it('with ice and stores, no empties: C, F, G → 930 m (C before F, G last)', () => {
    const input: PlanInput = {
      facility: SUPSA,
      stops: [{ id: '44', types: ['C'], carts: { F: 2 } }],
      withEmpties: false,
      ice: true,
    };
    const result = planLoad(input);
    expect(result.order).toEqual(['C', 'F', 'G']);
    expect(result.meters).toBe(930);
    expect(result.blocked).toBe(0);
  });

  it('ice without stores is the internal trip C → F → 780 m (no D, no G)', () => {
    const result = planLoad({ facility: SUPSA, stops: [], ice: true });
    expect(result.order).toEqual(['C', 'F']);
    expect(result.meters).toBe(780);
    expect(result.columns).toEqual([[], [], []]);
    expect(result.deliverySteps).toEqual([]);
  });

  it('no carts and no ice: only D when there are empties to leave', () => {
    expect(planLoad({ facility: SUPSA, stops: [] })).toEqual({
      order: ['D'],
      meters: 320,
      columns: [[], [], []],
      blocked: 0,
      over: 0,
      emptyMoves: 0,
      deliverySteps: [],
    });
    const firstTrip = planLoad({ facility: SUPSA, stops: [], withEmpties: false });
    expect(firstTrip.order).toEqual([]);
    expect(firstTrip.meters).toBe(0);
  });

  it('reports the surplus when the total exceeds the capacity (spec §5 rule 3)', () => {
    const input: PlanInput = {
      facility: SUPSA,
      stops: [
        { id: '17', types: ['S'], carts: { A: 10 } },
        { id: '48', types: ['S'], carts: { A: 10 } },
        { id: 'A0', types: ['S'], carts: { A: 10 } },
        { id: '31', types: ['S'], carts: { A: 10 } },
      ],
      withEmpties: false,
    };
    const result = planLoad(input);
    // 40 carts against a capacity of 30: 10 are reported as surplus.
    expect(result.over).toBe(10);
    expect(result.columns.map((column) => column.length)).toEqual([10, 10, 10]);
    expect(result.blocked).toBe(0);
    const placed = result.columns.reduce((sum, column) => sum + column.length, 0);
    expect(placed + result.over).toBe(40);
  });

  it('capacity 34 balances the columns 12/11/11 without surplus', () => {
    const input: PlanInput = {
      facility: SUPSA,
      stops: [
        { id: '17', types: ['S'], carts: { A: 9 } },
        { id: '48', types: ['S'], carts: { A: 9 } },
        { id: 'A0', types: ['S'], carts: { A: 8 } },
        { id: '31', types: ['S'], carts: { A: 8 } },
      ],
      capacity: 34,
      withEmpties: false,
    };
    const result = planLoad(input);
    expect(result.over).toBe(0);
    expect(result.blocked).toBe(0);
    expect(result.columns.map((column) => column.length).sort((a, b) => a - b)).toEqual([
      11, 11, 12,
    ]);
  });
});

/** Arbitrary planner input over the §2 installation, bounded to keep runs fast. */
const loadTypeArb = fc.constantFrom('S', 'V', 'C', 'P');
const stopArb: fc.Arbitrary<StopInput> = fc.record({
  id: fc.constantFrom('17', '48', 'A0', '31', '44'),
  types: fc.uniqueArray(loadTypeArb, { minLength: 1, maxLength: 3 }),
  carts: fc.record({
    A: fc.nat({ max: 3 }),
    B: fc.nat({ max: 3 }),
    C: fc.nat({ max: 3 }),
    E: fc.nat({ max: 3 }),
    F: fc.nat({ max: 3 }),
  }),
});
const facilityArb: fc.Arbitrary<Facility> = fc.record({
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
const inputArb: fc.Arbitrary<PlanInput> = fc.record({
  stops: fc.array(stopArb, { maxLength: 4 }),
  facility: facilityArb,
  capacity: fc.constantFrom(30, 34),
  withEmpties: fc.boolean(),
  ice: fc.boolean(),
});

describe('planLoad · propiedades (spec §7, fast-check)', () => {
  it('conserva la suma de carros: columnas + sobrantes = carros cargados', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = planLoad(input);
        const placed = result.columns.reduce((sum, column) => sum + column.length, 0);
        expect(placed + result.over).toBe(cartTotal(input));
      }),
    );
  });

  it('las columnas están dentro de capacidad y equilibradas (±1)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const capacity = input.capacity ?? 30;
        const result = planLoad(input);
        const sizes = result.columns.map((column) => column.length);
        const widest = capacity - 2 * Math.floor(capacity / 3);
        for (const size of sizes) expect(size).toBeLessThanOrEqual(widest);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('si blocked = 0 la simulación nunca saca carros de otra tienda (LIFO)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = planLoad(input);
        let lifo = true;
        for (const column of result.columns) {
          for (let i = 1; i < column.length; i++) {
            const deeper = column[i - 1];
            const current = column[i];
            if (deeper === undefined || current === undefined) continue;
            if (current.stop > deeper.stop) lifo = false;
          }
        }
        // blocked = 0 ⟺ every column reads non-increasing deep → door.
        expect(result.blocked === 0).toBe(lifo);
      }),
    );
  });

  it('el resultado no cambia al repetir la llamada', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        expect(planLoad(input)).toEqual(planLoad(input));
      }),
    );
  });

  it('visita cada muelle una sola vez, D primero con vacíos y G al final', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = planLoad(input);
        const withEmpties = input.withEmpties ?? true;
        if (cartTotal(input) === 0 && input.ice === true) {
          expect(result.order).toEqual(['C', 'F']);
          return;
        }
        if (cartTotal(input) === 0) {
          expect(result.order).toEqual(withEmpties ? ['D'] : []);
          return;
        }
        expect(new Set(result.order).size).toBe(result.order.length);
        expect(result.order.at(-1)).toBe('G');
        expect(result.order[0]).toBe(withEmpties ? 'D' : result.order[0]);
        expect(result.order.slice(1, -1)).not.toContain('D');
      }),
    );
  });

  it('los metros son los del recorrido declarado (ida y vuelta desde la entrada)', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const result = planLoad(input);
        expect(result.meters).toBe(distance(input.facility, result.order));
      }),
    );
  });
});

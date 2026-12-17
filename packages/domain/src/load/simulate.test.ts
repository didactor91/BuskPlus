/**
 * simulateDelivery tests: the empties simulation of 03-DOMAIN-PLANNER-SPEC §5.5
 * and the public API of TDD §3 (`simulateDelivery(columns, stops) → { moves, steps }`).
 */
import { describe, expect, it } from 'vitest';
import type { Cart, DockCode, StopInput } from '../types';
import { simulateDelivery } from './simulate';

const cart = (stop: number, storeId: string, dock: DockCode, blocked = false): Cart => ({
  stop,
  storeId,
  dock,
  blocked,
});

/** Stops of the golden functional case; the simulation only walks their positions. */
const functionalStops: StopInput[] = [
  { id: '17', types: [], carts: {} },
  { id: '48', types: [], carts: {} },
  { id: 'A0', types: [], carts: {} },
  { id: '31', types: [], carts: {} },
];

/** Winning columns of the functional case (legacy lcalc): deep → door. */
const functionalColumns: Cart[][] = [
  [
    cart(4, '31', 'A'),
    cart(4, '31', 'A'),
    cart(4, '31', 'B'),
    cart(4, '31', 'B'),
    cart(4, '31', 'C'),
    cart(4, '31', 'C'),
    cart(4, '31', 'E'),
    cart(4, '31', 'E'),
  ],
  [
    cart(4, '31', 'F'),
    cart(4, '31', 'F'),
    cart(3, 'A0', 'A'),
    cart(3, 'A0', 'A'),
    cart(3, 'A0', 'B'),
    cart(3, 'A0', 'B'),
    cart(3, 'A0', 'C'),
    cart(3, 'A0', 'C'),
  ],
  [
    cart(3, 'A0', 'F'),
    cart(3, 'A0', 'F'),
    cart(3, 'A0', 'E'),
    cart(3, 'A0', 'E'),
    cart(2, '48', 'E'),
    cart(2, '48', 'E'),
    cart(1, '17', 'E'),
    cart(1, '17', 'E'),
  ],
];

describe('simulateDelivery · golden del caso funcional', () => {
  it('reproduces the planLoad delivery steps (spec §6 shape, 1-based stops)', () => {
    expect(simulateDelivery(functionalColumns, functionalStops)).toEqual({
      moves: 6,
      steps: [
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
      ],
    });
  });
});

describe('simulateDelivery · reglas de vacíos (spec §5.5)', () => {
  it('stops without carts produce no step', () => {
    expect(simulateDelivery([], functionalStops)).toEqual({ moves: 0, steps: [] });
  });

  it('a cart loaded behind an earlier stop comes out and goes back without counting as a move', () => {
    // [stop 1, stop 2] is a blocked layout: at stop 1 the stop-2 cart is pulled
    // out and put back; the empty goes to the column without pending carts.
    const columns: Cart[][] = [[cart(1, '17', 'A'), cart(2, '48', 'A')], [], []];
    expect(simulateDelivery(columns, functionalStops)).toEqual({
      moves: 0,
      steps: [
        { stop: 1, outFrom: [0], movedEmpties: 0, putEmpties: [[1, 1]] },
        { stop: 2, outFrom: [0], movedEmpties: 0, putEmpties: [[0, 1]] },
      ],
    });
  });

  it('counts an empty in the way as a moved empty', () => {
    // Single column deep → door: stop 2 ×2, stop 1. The empty loaded at stop 1
    // sits at the door of the only column, so it must move at stop 2.
    const columns: Cart[][] = [[cart(2, '48', 'A'), cart(2, '48', 'A'), cart(1, '17', 'A')]];
    expect(simulateDelivery(columns, functionalStops.slice(0, 2))).toEqual({
      moves: 1,
      steps: [
        { stop: 1, outFrom: [0], movedEmpties: 0, putEmpties: [[0, 1]] },
        { stop: 2, outFrom: [0], movedEmpties: 1, putEmpties: [[0, 3]] },
      ],
    });
  });

  it('leaves empties out when no column has room (oversized input)', () => {
    // Defensive branch: every column is at its physical limit after the stop.
    const columns: Cart[][] = [
      [
        ...Array.from({ length: 10 }, () => cart(2, '48', 'A')),
        ...Array.from({ length: 10 }, () => cart(1, '17', 'A')),
      ],
      Array.from({ length: 10 }, () => cart(2, '48', 'B')),
      Array.from({ length: 10 }, () => cart(2, '48', 'C')),
    ];
    expect(simulateDelivery(columns, functionalStops.slice(0, 1))).toEqual({
      moves: 0,
      steps: [{ stop: 1, outFrom: [0], movedEmpties: 0, putEmpties: [] }],
    });
  });

  it('a real turned load (12/11/11) only fits back with capacity 34', () => {
    // A 34-cart load delivered at its only stop: 34 empties to reload.
    const columns: Cart[][] = [
      Array.from({ length: 12 }, () => cart(1, '17', 'A')),
      Array.from({ length: 11 }, () => cart(1, '17', 'B')),
      Array.from({ length: 11 }, () => cart(1, '17', 'C')),
    ];
    expect(simulateDelivery(columns, functionalStops.slice(0, 1), 34)).toEqual({
      moves: 0,
      steps: [
        {
          stop: 1,
          outFrom: [0, 1, 2],
          movedEmpties: 0,
          putEmpties: [
            [0, 12],
            [1, 11],
            [2, 11],
          ],
        },
      ],
    });
    // Simulated with the default capacity 30, 4 empties find no room.
    expect(simulateDelivery(columns, functionalStops.slice(0, 1))).toEqual({
      moves: 0,
      steps: [
        {
          stop: 1,
          outFrom: [0, 1, 2],
          movedEmpties: 0,
          putEmpties: [
            [0, 10],
            [1, 10],
            [2, 10],
          ],
        },
      ],
    });
  });

  it('prefers the column without pending carts, then the one that unloads later', () => {
    // At stop 1: column 1 keeps stop-3 carts, column 2 keeps stop-2 carts; column 3 is free.
    const columns: Cart[][] = [
      [cart(3, 'A0', 'A'), cart(1, '17', 'A')],
      [cart(2, '48', 'B'), cart(1, '17', 'B')],
      [],
    ];
    const { steps } = simulateDelivery(columns, functionalStops.slice(0, 1));
    expect(steps[0]?.outFrom).toEqual([0, 1]);
    expect(steps[0]?.putEmpties).toEqual([[2, 2]]);
  });

  it('does not mutate the columns it receives', () => {
    const columns: Cart[][] = [[cart(1, '17', 'A'), cart(2, '48', 'A')], [], []];
    const snapshot = JSON.stringify(columns);
    simulateDelivery(columns, functionalStops);
    expect(JSON.stringify(columns)).toBe(snapshot);
  });
});

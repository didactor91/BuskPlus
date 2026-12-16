/**
 * Delivery simulation (03-DOMAIN-PLANNER-SPEC §5.5, TDD §3).
 *
 * At every stop the driver takes out that stop's carts and loads as many
 * empties as carts left behind. Empties go to the column without pending
 * carts or, failing that, to the one that unloads later; an empty that is in
 * the way counts as a "moved empty" (vacío a mover). Pure and deterministic.
 */

import type { Cart, DeliveryStep, StopInput } from '../types';

/** Result of simulating the delivery of a load (TDD §3). */
export interface DeliverySimulation {
  /** Moved empties summed over all stops (spec §5 rule 5). */
  moves: number;
  /** One step per stop that took carts out; `stop` is 1-based, columns are 0-based (spec §6). */
  steps: DeliveryStep[];
}

/** Physical capacity of the 3 truck columns: the first one takes the remainder (spec §4). */
export function columnCapacities(capacity: 30 | 34): [number, number, number] {
  const base = Math.floor(capacity / 3);
  return [capacity - 2 * base, base, base];
}

/** One cart slot while delivering: `empty` slots are the empties loaded along the way. */
interface Slot {
  stop: number;
  empty: boolean;
}

/** Legacy sentinel for "no pending carts" in the empties score (stops ≤ 99 like v11). */
const NO_PENDING_STOP = 99;

/**
 * Simulates the delivery of `columns` (deep → door cart stacks) over `stops`
 * and reports where carts come out and where empties are loaded. `capacity`
 * bounds how many carts (including empties) fit per column; it defaults to 30
 * so the two-argument call of TDD §3 keeps working. Pure and deterministic.
 */
export function simulateDelivery(
  columns: ReadonlyArray<readonly Cart[]>,
  stops: ReadonlyArray<StopInput>,
  capacity: 30 | 34 = 30,
): DeliverySimulation {
  const limits = columnCapacities(capacity);
  const truck: Slot[][] = columns.map((column) =>
    column.map((cart) => ({ stop: cart.stop, empty: false })),
  );
  const steps: DeliveryStep[] = [];
  let moves = 0;

  for (let position = 1; position <= stops.length; position++) {
    let empties = 0;
    let movedEmpties = 0;
    const outFrom: number[] = [];

    truck.forEach((stack, col) => {
      const first = stack.findIndex((slot) => !slot.empty && slot.stop === position);
      if (first < 0) return;
      outFrom.push(col);
      for (const slot of stack.splice(first)) {
        if (slot.empty) {
          movedEmpties++;
          empties++;
        } else if (slot.stop === position) {
          empties++;
        } else {
          // Cart of another stop in the way: only with blocked carts; back it goes.
          stack.push(slot);
        }
      }
    });
    if (outFrom.length === 0) continue;
    moves += movedEmpties;

    const putCounts: [number, number, number] = [0, 0, 0];
    for (let n = 0; n < empties; n++) {
      let target = -1;
      let bestScore = Number.NEGATIVE_INFINITY;
      truck.forEach((stack, col) => {
        const limit = limits[col] ?? capacity;
        if (stack.length >= limit) return;
        const pending = stack.filter((slot) => !slot.empty).map((slot) => slot.stop);
        // Later pending stop first, then the shorter column (spec §5 rule 5).
        const score = Math.min(...pending, NO_PENDING_STOP) * 100 - stack.length;
        if (score > bestScore) {
          bestScore = score;
          target = col;
        }
      });
      if (target < 0) break;
      const stack = truck[target];
      if (stack === undefined) break;
      stack.push({ stop: 0, empty: true });
      putCounts[target] = (putCounts[target] ?? 0) + 1;
    }

    const putEmpties: [col: number, n: number][] = [];
    putCounts.forEach((count, col) => {
      if (count > 0) putEmpties.push([col, count]);
    });
    steps.push({ stop: position, outFrom, movedEmpties, putEmpties });
  }

  return { moves, steps };
}

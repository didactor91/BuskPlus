/**
 * Load planner (03-DOMAIN-PLANNER-SPEC §4–§6, TDD §3).
 *
 * Evaluates every permutation of the needed docks (max 5! = 120) × balanced
 * column distributions × the 3 assignment strategies (mejor ajuste, mayor
 * hueco, grupos por tienda) and keeps the first candidate with the smallest
 * lexicographic key: over → blocked → emptyMoves → meters → dock A as early
 * as possible (spec §5 rule 6). Ties keep the first candidate (rule 7).
 * Pure and deterministic: no DOM, no Node APIs, no clocks.
 */

import { distance } from '../facility';
import { docksFor } from '../parse';
import { DOCK_CODES, type Cart, type DockCode, type PlanInput, type PlanResult, type StopInput } from '../types';
import { simulateDelivery } from './simulate';

/** Columns of the truck (spec §5 rule 3). */
const COLUMN_COUNT = 3;

/** Docks that can be part of a load route: every dock except D (unload) and G (office). */
const LOAD_DOCKS: readonly DockCode[] = DOCK_CODES.filter(
  (dock) => dock !== 'D' && dock !== 'G',
);

/** A cart to load, before knowing its column (spec §4). */
interface LoadCart {
  /** 1-based position of the stop in the delivery order. */
  stop: number;
  storeId: string;
  dock: DockCode;
}

/** Balanced target sizes of the 3 columns: they differ by at most 1 (spec §5 rule 3). */
type Capset = [number, number, number];

/** Lexicographic candidate key (spec §5 rule 6). */
type CandidateKey = [over: number, blocked: number, emptyMoves: number, meters: number, dockAPosition: number];

/** Result of assigning carts to columns with one strategy. */
interface Assignment {
  columns: Cart[][];
  /** Carts loaded behind an earlier stop's cart: they come out and go back at delivery. */
  blocked: number;
  /** Carts that do not fit in the truck (spec §5 rule 3). */
  over: number;
}

interface Candidate {
  order: DockCode[];
  meters: number;
  assignment: Assignment;
  key: CandidateKey;
  emptyMoves: number;
  deliverySteps: PlanResult['deliverySteps'];
}

/** Carts of every stop, dock by dock following the stop's needed docks (spec §4). */
function collectCarts(stops: ReadonlyArray<StopInput>): LoadCart[] {
  const carts: LoadCart[] = [];
  stops.forEach((stop, index) => {
    for (const dock of docksFor(stop.types)) {
      const count = stop.carts[dock] ?? 0;
      for (let n = 0; n < count; n++) {
        carts.push({ stop: index + 1, storeId: stop.id, dock });
      }
    }
  });
  return carts;
}

/** Docks to visit: those with carts, plus C and F when carrying ice (legacy lcalc). */
function candidateDocks(carts: ReadonlyArray<LoadCart>, ice: boolean): DockCode[] {
  return LOAD_DOCKS.filter(
    (dock) =>
      carts.some((cart) => cart.dock === dock) || (ice && (dock === 'C' || dock === 'F')),
  );
}

/** Permutations in first-rotation order, like the legacy `lperms`. */
function permutations(docks: readonly DockCode[]): DockCode[][] {
  if (docks.length < 2) return [[...docks]];
  const result: DockCode[][] = [];
  docks.forEach((dock, index) => {
    const rest = docks.filter((_, i) => i !== index);
    for (const tail of permutations(rest)) result.push([dock, ...tail]);
  });
  return result;
}

/** Balanced column-size distributions, deduplicated across their rotations (legacy lcalc). */
function balancedCapsets(total: number, capacity: 30 | 34): Capset[] {
  const fitted = Math.min(total, capacity);
  const base = Math.floor(fitted / COLUMN_COUNT);
  const remainder = fitted % COLUMN_COUNT;
  const seen = new Set<string>();
  const capsets: Capset[] = [];
  for (let rotation = 0; rotation < COLUMN_COUNT; rotation++) {
    const extra = (k: number): number => (((k - rotation + 3) % 3) < remainder ? 1 : 0);
    const capset: Capset = [base + extra(0), base + extra(1), base + extra(2)];
    const signature = capset.join(',');
    if (!seen.has(signature)) {
      seen.add(signature);
      capsets.push(capset);
    }
  }
  return capsets;
}

function lexLess(a: CandidateKey, b: CandidateKey): boolean {
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined) return false;
    if (x !== y) return x < y;
  }
  return false;
}

/** Mutable state of one column while assigning. */
interface ColumnState {
  carts: Cart[];
  /** Smallest stop index in the column: a cart may only join its door side if it unloads no later. */
  nextStop: number;
  /** Target size of this candidate distribution. */
  cap: number;
}

function newColumnState(cap: number): ColumnState {
  return { carts: [], nextStop: Number.POSITIVE_INFINITY, cap };
}

function stateOf(columns: ReadonlyArray<ColumnState | undefined>, index: number): ColumnState | undefined {
  return columns[index];
}

/**
 * Sequential strategies (spec §5 rule 4): carts of each visited dock, latest
 * stop first. `best-fit` picks the column that unloads soonest; `widest-gap`
 * picks the one with the most room left (legacy `asg` modes 0 and 1).
 */
function assignSequentially(
  order: readonly DockCode[],
  capset: Capset,
  mode: 'best-fit' | 'widest-gap',
  carts: ReadonlyArray<LoadCart>,
): Assignment {
  const columns: Array<ColumnState | undefined> = capset.map(newColumnState);
  let blocked = 0;
  let over = 0;
  for (const dock of order) {
    const dockCarts = carts
      .filter((cart) => cart.dock === dock)
      .sort((a, b) => b.stop - a.stop);
    for (const cart of dockCarts) {
      let chosen = -1;
      for (let k = 0; k < columns.length; k++) {
        const column = stateOf(columns, k);
        if (column === undefined || column.carts.length >= column.cap) continue;
        if (column.nextStop < cart.stop) continue; // would have to be reordered
        const current = stateOf(columns, chosen);
        if (current === undefined) {
          chosen = k;
          continue;
        }
        const better =
          mode === 'best-fit'
            ? column.nextStop < current.nextStop
            : column.cap - column.carts.length > current.cap - current.carts.length;
        if (better) chosen = k;
      }
      const violatesOrder = chosen < 0;
      if (violatesOrder) {
        for (let k = 0; k < columns.length; k++) {
          const column = stateOf(columns, k);
          const current = stateOf(columns, chosen);
          if (column === undefined || column.carts.length >= column.cap) continue;
          if (current === undefined || column.carts.length < current.carts.length) chosen = k;
        }
      }
      const target = stateOf(columns, chosen);
      if (target === undefined) {
        over++;
        continue;
      }
      if (violatesOrder) blocked++;
      target.carts.push({
        stop: cart.stop,
        storeId: cart.storeId,
        dock: cart.dock,
        blocked: violatesOrder,
      });
      target.nextStop = Math.min(target.nextStop, cart.stop);
    }
  }
  return { columns: columns.map((column) => column?.carts ?? []), blocked, over };
}

/**
 * Store-group strategy (spec §5 rule 4, legacy `grp`): carts grouped by stop,
 * latest stops first, filling the columns one by one; violations of the
 * unloading order are reported as blocked carts.
 */
function assignByStoreGroups(
  order: readonly DockCode[],
  capset: Capset,
  carts: ReadonlyArray<LoadCart>,
): Assignment {
  const columns: Array<ColumnState | undefined> = capset.map(newColumnState);
  const columnOf = new Map<LoadCart, number>();
  const byLatestStop = [...carts].sort(
    (a, b) => b.stop - a.stop || LOAD_DOCKS.indexOf(a.dock) - LOAD_DOCKS.indexOf(b.dock),
  );
  let columnIndex = 0;
  let filled = 0;
  let over = 0;
  for (const cart of byLatestStop) {
    for (;;) {
      const column = stateOf(columns, columnIndex);
      const isLast = columnIndex === columns.length - 1;
      if (column !== undefined && filled >= column.cap && !isLast) {
        columnIndex++;
        filled = 0;
        continue;
      }
      break;
    }
    const column = stateOf(columns, columnIndex);
    if (column === undefined || filled >= column.cap) {
      over++;
      continue;
    }
    columnOf.set(cart, columnIndex);
    filled++;
  }

  let blocked = 0;
  for (const dock of order) {
    const dockCarts = carts
      .filter((cart) => cart.dock === dock)
      .sort((a, b) => b.stop - a.stop);
    for (const cart of dockCarts) {
      const index = columnOf.get(cart);
      const column = index === undefined ? undefined : stateOf(columns, index);
      if (index === undefined || column === undefined) continue; // surplus cart
      const violatesOrder = cart.stop > column.nextStop;
      if (violatesOrder) blocked++;
      column.carts.push({
        stop: cart.stop,
        storeId: cart.storeId,
        dock: cart.dock,
        blocked: violatesOrder,
      });
      column.nextStop = Math.min(column.nextStop, cart.stop);
    }
  }
  return { columns: columns.map((column) => column?.carts ?? []), blocked, over };
}

function assign(
  order: readonly DockCode[],
  capset: Capset,
  mode: 0 | 1 | 2,
  carts: ReadonlyArray<LoadCart>,
): Assignment {
  if (mode === 2) return assignByStoreGroups(order, capset, carts);
  return assignSequentially(order, capset, mode === 0 ? 'best-fit' : 'widest-gap', carts);
}

/** Result for a load with no carts: the internal ice trip or just the D stop. */
function emptyLoadResult(
  facility: PlanInput['facility'],
  withEmpties: boolean,
  ice: boolean,
): PlanResult {
  const order: DockCode[] = ice ? ['C', 'F'] : withEmpties ? ['D'] : [];
  return {
    order,
    meters: distance(facility, order),
    columns: [[], [], []],
    blocked: 0,
    over: 0,
    emptyMoves: 0,
    deliverySteps: [],
  };
}

/**
 * Plans the load of the truck for the given stops (spec §4–§6): the best
 * visiting order, the balanced columns of carts and the delivery steps of the
 * empties. Deterministic; ties keep the first candidate (spec §5 rule 7).
 */
export function planLoad(input: PlanInput): PlanResult {
  const capacity = input.capacity ?? 30;
  const withEmpties = input.withEmpties ?? true;
  const ice = input.ice ?? false;
  const carts = collectCarts(input.stops);
  if (carts.length === 0) return emptyLoadResult(input.facility, withEmpties, ice);

  const docks = candidateDocks(carts, ice);
  const capsets = balancedCapsets(carts.length, capacity);
  let best: Candidate | undefined;

  for (const dockOrder of permutations(docks)) {
    if (ice && dockOrder.indexOf('C') >= dockOrder.indexOf('F')) continue; // C before F
    const lead: DockCode[] = withEmpties ? ['D'] : [];
    const order: DockCode[] = [...lead, ...dockOrder, 'G'];
    const meters = distance(input.facility, order);
    for (const capset of capsets) {
      for (const mode of [0, 1, 2] as const) {
        const assignment = assign(dockOrder, capset, mode, carts);
        const simulation = simulateDelivery(assignment.columns, input.stops, capacity);
        const key: CandidateKey = [
          assignment.over,
          assignment.blocked,
          simulation.moves,
          meters,
          dockOrder.indexOf('A'),
        ];
        if (best === undefined || lexLess(key, best.key)) {
          best = {
            order,
            meters,
            assignment,
            key,
            emptyMoves: simulation.moves,
            deliverySteps: simulation.steps,
          };
        }
      }
    }
  }

  if (best === undefined) {
    // Unreachable: carts imply at least one candidate dock, hence one candidate.
    throw new Error(`planLoad: no candidate for facility ${input.facility.id}`);
  }

  return {
    order: best.order,
    meters: best.meters,
    columns: best.assignment.columns,
    blocked: best.assignment.blocked,
    over: best.assignment.over,
    emptyMoves: best.emptyMoves,
    deliverySteps: best.deliverySteps,
  };
}

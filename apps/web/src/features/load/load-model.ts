/**
 * Load model (RFC FR-D4, TDD §5.2): pure helpers that bridge the Mi Ruta trip
 * (one cart count per store) and the domain load planner (carts per dock),
 * plus the reference facility of 03-DOMAIN-PLANNER-SPEC §2 and the Spanish
 * texts shared by the Carga components. No DOM here: every function is pure
 * and deterministic, so the components stay thin and testable.
 */
import {
  DOCK_CODES,
  docksFor,
  iceTrip,
  neverasTrip,
  planLoad,
  type Cart,
  type DockCode,
  type Facility,
  type PlanInput,
  type PlanResult,
  type StopInput,
} from '@buskplu/domain';
import type { RouteStop, RouteTrip } from '../route/route-model.js';
import { storeCatalog } from '../route/store-catalog.js';

/** Reference installation of 03-DOMAIN-PLANNER-SPEC §2 (plataforma SUPSA). */
export const DEFAULT_FACILITY: Facility = {
  id: 'supsa',
  entry: 160,
  docks: { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 },
};

/** Human names of the docks (legacy v11 Carga tab, read-only reference). */
export const DOCK_NAMES: Readonly<Record<DockCode, string>> = {
  A: 'Seco abajo',
  B: 'Seco arriba',
  C: 'Pescado',
  D: 'Descarga',
  E: 'Verdura',
  F: 'Carne',
  G: 'Oficina',
};

export const dockName = (dock: DockCode): string => DOCK_NAMES[dock];

/** Store label shown in tables and the truck (shop code, uppercase). */
export const storeLabel = (storeId: string): string => storeId.toUpperCase();

/** Store name without the catalog prefix; unknown ids fall back to the id. */
export const storeName = (storeId: string): string => {
  const store = storeCatalog().find((entry) => entry.shopId === storeId);
  if (store === undefined) return storeId;
  return store.name.replace(/^Plusfr[ée]sc:\s*/i, '').trim();
};

/** User options of the load planner (TDD §5.2). */
export interface LoadOptions {
  capacity: 30 | 34;
  withEmpties: boolean;
  ice: boolean;
}

/** Legacy defaults: 3×10, and empties on every trip but the first of the shift. */
export const defaultLoadOptions = (firstTrip: boolean): LoadOptions => ({
  capacity: 30,
  withEmpties: !firstTrip,
  ice: false,
});

/** Validation boundary for the `facility` input (structural, no zod here). */
export const parseFacility = (value: unknown): Facility | null => {
  if (value === null || typeof value !== 'object') return null;
  const candidate = value as Partial<Facility>; // `as` at the validation boundary
  if (typeof candidate.id !== 'string' || candidate.id === '') return null;
  if (
    typeof candidate.entry !== 'number' ||
    !Number.isFinite(candidate.entry) ||
    candidate.entry < 0
  ) {
    return null;
  }
  const rawDocks = candidate.docks;
  if (rawDocks === null || typeof rawDocks !== 'object') return null;
  const source = rawDocks as Record<string, unknown>;
  const docks = {} as Record<DockCode, number>;
  for (const dock of DOCK_CODES) {
    const position = source[dock];
    if (typeof position !== 'number' || !Number.isFinite(position) || position < 0) return null;
    docks[dock] = position;
  }
  return { id: candidate.id, entry: candidate.entry, docks };
};

/** Validation boundary for the `columns` input of the truck view. */
export const parseColumns = (value: unknown): Cart[][] | null => {
  if (!Array.isArray(value)) return null;
  const columns: Cart[][] = [];
  for (const column of value.slice(0, 3)) {
    if (!Array.isArray(column)) return null;
    const carts: Cart[] = [];
    for (const entry of column) {
      if (entry === null || typeof entry !== 'object') return null;
      const candidate = entry as Partial<Cart>; // `as` at the validation boundary
      if (!Number.isInteger(candidate.stop) || (candidate.stop ?? 0) < 1) return null;
      if (typeof candidate.storeId !== 'string' || candidate.storeId === '') return null;
      if (typeof candidate.dock !== 'string') return null;
      if (!(DOCK_CODES as readonly string[]).includes(candidate.dock)) return null;
      carts.push({
        stop: candidate.stop as number,
        storeId: candidate.storeId,
        dock: candidate.dock as DockCode,
        blocked: candidate.blocked === true,
      });
    }
    columns.push(carts);
  }
  return columns;
};

/** Validation boundary for the `order` input of the dock map. */
export const parseOrder = (value: unknown): DockCode[] | null => {
  if (!Array.isArray(value)) return null;
  const order: DockCode[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') return null;
    if (!(DOCK_CODES as readonly string[]).includes(entry)) return null;
    order.push(entry as DockCode);
  }
  return order;
};

/**
 * Spreads the cart count of a store over its needed docks: the base share for
 * every dock and the remainder, one by one, to the first docks in canonical
 * order. Without carts or docks the distribution is empty.
 */
export const distributeCarts = (
  carts: number,
  docks: readonly DockCode[],
): Partial<Record<DockCode, number>> => {
  const distribution: Partial<Record<DockCode, number>> = {};
  if (carts <= 0 || docks.length === 0) return distribution;
  const base = Math.floor(carts / docks.length);
  let remainder = carts % docks.length;
  for (const dock of docks) {
    let count = base;
    if (remainder > 0) {
      count += 1;
      remainder -= 1;
    }
    if (count > 0) distribution[dock] = count;
  }
  return distribution;
};

/** Maps a route stop (carts per store) to a planner stop (carts per dock). */
export const stopToPlanStop = (stop: RouteStop): StopInput => ({
  id: stop.storeId,
  types: [...stop.types],
  carts: distributeCarts(stop.carts, docksFor(stop.types)),
});

/** Builds the domain planner input from the route trip and the options. */
export const tripToPlanInput = (
  trip: RouteTrip,
  facility: Facility,
  options: LoadOptions,
): PlanInput => ({
  facility,
  capacity: options.capacity,
  withEmpties: options.withEmpties,
  ice: options.ice,
  stops: trip.stops.map(stopToPlanStop),
});

/** Plans the load of the trip with the pure domain planner. */
export const planTrip = (trip: RouteTrip, facility: Facility, options: LoadOptions): PlanResult =>
  planLoad(tripToPlanInput(trip, facility, options));

/** True when at least one stop contributes carts to a dock. */
export const hasPlannedCarts = (trip: RouteTrip): boolean =>
  trip.stops.some((stop) => stop.carts > 0 && docksFor(stop.types).length > 0);

/** Card of an internal trip (hielo C → F or neveras D → F), spec §4. */
export interface InternalTripCard {
  readonly order: DockCode[];
  readonly meters: number;
  readonly steps: readonly string[];
  readonly note: string;
}

export const internalTripCard = (
  kind: 'hielo' | 'neveras',
  facility: Facility,
): InternalTripCard => {
  const trip = kind === 'hielo' ? iceTrip(facility) : neverasTrip(facility);
  return {
    order: trip.order,
    meters: trip.meters,
    steps:
      kind === 'hielo'
        ? [`C · ${dockName('C')}: cargar el hielo`, `F · ${dockName('F')}: dejar el hielo`]
        : [`D · ${dockName('D')}: cargar las neveras`, `F · ${dockName('F')}: dejar las neveras`],
    note:
      kind === 'hielo' ? 'Viaje interno: no pasa por D ni por G.' : 'Viaje interno: no pasa por G.',
  };
};

/** Alternative text of the truck seen from above (3 columns, counts). */
export const describeColumns = (columns: ReadonlyArray<readonly Cart[]>): string => {
  const parts = columns.map((column, index) => {
    const count = column.length;
    return count === 0
      ? `columna ${index + 1} vacía`
      : `columna ${index + 1}, ${count} ${count === 1 ? 'carro' : 'carros'}`;
  });
  return `Camión visto desde arriba: ${parts.join('; ')}.`;
};

/** Visible text of a visit order. */
export const describeOrder = (order: readonly DockCode[]): string => order.join(' → ');

/** Alternative text of the platform map: dock positions and the visit order. */
export const describeFacilityMap = (facility: Facility, order: readonly DockCode[]): string => {
  const docks = DOCK_CODES.map((dock) => ({ dock, position: facility.docks[dock] }))
    .sort((a, b) => a.position - b.position)
    .map(({ dock, position }) => `${dock} (${dockName(dock)}) a ${position} m`);
  const visit = order.length === 0 ? 'ninguno' : describeOrder(order);
  return `Plano de la plataforma ${facility.id}: ${docks.join(', ')}; entrada a ${facility.entry} m. Orden de visita: ${visit}.`;
};

/** Loading steps per visited dock: which store carts go into which column. */
export const orderSteps = (result: PlanResult, trip: RouteTrip | null, ice: boolean): string[] => {
  const steps: string[] = [];
  const loadedCarts = result.columns.reduce((total, column) => total + column.length, 0);
  for (const dock of result.order) {
    if (dock === 'D') {
      steps.push(`D · ${dockName('D')}: dejar los carros vacíos`);
      continue;
    }
    if (dock === 'G') {
      const stores =
        trip === null
          ? new Set(result.columns.flat().map((cart) => cart.storeId)).size
          : trip.stops.filter((stop) => stop.types.some((type) => type !== 'RC')).length;
      steps.push(
        `G · ${dockName('G')}: descarga de ${stores} ${stores === 1 ? 'tienda' : 'tiendas'} y ${loadedCarts} carros`,
      );
      continue;
    }
    const groups = new Map<
      string,
      { storeId: string; column: number; stop: number; count: number }
    >();
    result.columns.forEach((column, columnIndex) => {
      for (const cart of column) {
        if (cart.dock !== dock) continue;
        const key = `${cart.storeId}|${columnIndex}`;
        const group = groups.get(key);
        if (group === undefined) {
          groups.set(key, {
            storeId: cart.storeId,
            column: columnIndex,
            stop: cart.stop,
            count: 1,
          });
        } else {
          group.count += 1;
        }
      }
    });
    const parts = [...groups.values()]
      .sort((a, b) => b.stop - a.stop || a.column - b.column)
      .map((group) => `${storeLabel(group.storeId)} ×${group.count} → col. ${group.column + 1}`);
    const prefix =
      ice && dock === 'C' ? 'cargar hielo; ' : ice && dock === 'F' ? 'dejar el hielo; ' : '';
    steps.push(`${dock} · ${dockName(dock)}: ${prefix}${parts.join(', ') || 'sin carros'}`);
  }
  return steps;
};

/** Delivery steps of the empties as human texts (one per step of the plan). */
export const deliveryStepsText = (result: PlanResult, trip: RouteTrip | null): string[] =>
  result.deliverySteps.map((step) => {
    const stop = trip?.stops[step.stop - 1];
    const label =
      stop === undefined
        ? `Parada ${step.stop}`
        : `${step.stop}. ${storeLabel(stop.storeId)} ${storeName(stop.storeId)}`;
    const out =
      step.outFrom.length === 0
        ? ''
        : `: saca de ${step.outFrom.map((column) => `col. ${column + 1}`).join(' y ')}`;
    const moved = step.movedEmpties > 0 ? `; antes aparta ${step.movedEmpties} vacíos` : '';
    const put =
      step.putEmpties.length === 0
        ? '. Vacíos → sin sitio'
        : `. Vacíos → ${step.putEmpties.map(([column, count]) => `col. ${column + 1} ×${count}`).join(', ')}`;
    return `${label}${out}${moved}${put}`;
  });

/**
 * Route model (RFC FR-D2): the Mi Ruta state kept by the feature store until
 * T-023 swaps the persistence adapter for IndexedDB. Store ids are the shop
 * codes of the static catalog (`02`, `B5`…), not yet the UUID keys of
 * `@buskplu/schema` `Trip`, which arrive with the API sync (T-105/T-106).
 * Load types and trip kinds are the shared contracts of `@buskplu/schema`.
 */
import type { LoadType, TripKind } from '@buskplu/schema';

export interface RouteStop {
  /** Shop code from the static catalog (e.g. `28`). */
  readonly storeId: string;
  /** Expanded base load types (S V C P RC), deduplicated, in picker order. */
  readonly types: readonly LoadType[];
  readonly carts: number;
  /** «Hecha»: the stop has been delivered. */
  readonly done: boolean;
}

export interface RouteTrip {
  readonly id: string;
  readonly label: string;
  readonly kind: TripKind;
  /** Odometer at the start; continues from the previous trip's kmEnd. */
  readonly kmStart: number | null;
  readonly kmEnd: number | null;
  readonly stops: readonly RouteStop[];
}

export interface RouteState {
  readonly trips: readonly RouteTrip[];
  readonly activeId: string | null;
}

export const emptyRouteState = (): RouteState => ({ trips: [], activeId: null });

/** Canonical picker order of the base load types. */
const CANONICAL_ORDER: readonly string[] = ['S', 'V', 'C', 'P', 'RC'];

/** Normalizes load types to the canonical picker order, deduplicated. */
export const sortTypes = (types: readonly LoadType[]): LoadType[] => {
  const wanted = new Set<string>(types);
  return CANONICAL_ORDER.filter((type) => wanted.has(type)) as LoadType[];
};

/** Client-side id for a trip (UUIDv7 at sync time, TDD §5.3). */
export const newTripId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `t${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
};

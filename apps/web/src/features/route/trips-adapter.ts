/**
 * Persistence adapters for the route store (TDD §5.1 `PersistenceAdapter`).
 * T-022 ships the localStorage adapter; the IndexedDB adapter arrives in
 * T-023. Everything read back is validated structurally and against the
 * shared `@buskplu/schema` enums, so corrupted or stale storage falls back
 * to the initial state instead of crashing the app.
 */
import { loadTypeSchema, tripKindSchema } from '@buskplu/schema';
import type { LoadType } from '@buskplu/schema';
import type { PersistenceAdapter } from '../../core/store.js';
import { indexedDbAdapter } from '../../storage/indexeddb.js';
import type { RouteState, RouteStop, RouteTrip } from './route-model.js';

export const ROUTE_STORAGE_KEY = 'buskplu-route';

/**
 * Structural validation boundary for a single trip; shared with the
 * `bp-trip-editor` `trip` property setter so both paths accept exactly the
 * same shapes.
 */
export function parseRouteTrip(value: unknown): RouteTrip | null {
  return validateTrip(value);
}

/** localStorage adapter; keyed, JSON snapshot per save (v11 parity, TDD §12). */
export function localStorageRouteAdapter(
  key: string = ROUTE_STORAGE_KEY,
): PersistenceAdapter<RouteState> {
  const storage = (): Storage | null => {
    try {
      return globalThis.localStorage;
    } catch {
      return null; // Storage can be unavailable (private mode, sandboxed frame).
    }
  };
  return {
    load: async (): Promise<RouteState | null> => {
      const store = storage();
      if (!store) return null;
      return parsePersisted(store.getItem(key));
    },
    save: async (state: RouteState): Promise<void> => {
      const store = storage();
      if (!store) return;
      store.setItem(key, JSON.stringify(state));
    },
  };
}

/**
 * Route adapter for the app (TDD §5.3): IndexedDB `trips` store is the source
 * of truth. The legacy localStorage key is still read as a migration path
 * (v11 parity, TDD §12) and mirrored on save so backups/exports keep working.
 */
export function routeAdapter(key: string = ROUTE_STORAGE_KEY): PersistenceAdapter<RouteState> {
  const legacy = localStorageRouteAdapter(key);
  const idb = indexedDbAdapter<RouteState>({
    store: 'trips',
    key,
    validate: (value) => validateState(value),
  });
  return {
    load: async (): Promise<RouteState | null> => {
      const fromLegacy = await legacy.load();
      if (fromLegacy !== null) {
        await idb.save(fromLegacy);
        return fromLegacy;
      }
      return idb.load();
    },
    save: async (state: RouteState): Promise<void> => {
      const mirror = legacy.save(state);
      const primary = idb.save(state);
      await Promise.all([primary, mirror]);
    },
  };
}

/** Structural validation boundary for everything read back from storage. */
const parsePersisted = (raw: string | null): RouteState | null => {
  if (raw === null || raw.trim() === '') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return validateState(parsed);
  } catch {
    return null;
  }
};

const toInt = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

function validateState(value: unknown): RouteState | null {
  if (!isObject(value)) return null;
  const rawTrips = value['trips'];
  if (!Array.isArray(rawTrips)) return null;
  const trips: RouteTrip[] = [];
  for (const entry of rawTrips) {
    const trip = validateTrip(entry);
    if (trip !== null) trips.push(trip);
  }
  const rawActive = value['activeId'];
  const activeId = typeof rawActive === 'string' ? rawActive : null;
  return {
    trips,
    activeId: activeId !== null && trips.some((trip) => trip.id === activeId) ? activeId : null,
  };
}

function validateTrip(value: unknown): RouteTrip | null {
  if (!isObject(value)) return null;
  const id = value['id'];
  const label = value['label'];
  if (typeof id !== 'string' || id === '' || typeof label !== 'string') return null;
  const kind = tripKindSchema.safeParse(value['kind'] ?? 'ruta');
  if (!kind.success) return null;
  const kmStart = value['kmStart'] === undefined ? null : toInt(value['kmStart']);
  const kmEnd = value['kmEnd'] === undefined ? null : toInt(value['kmEnd']);
  if (kmStart !== null && kmEnd !== null && kmEnd < kmStart) return null;
  const rawStops = value['stops'];
  const stops = Array.isArray(rawStops)
    ? rawStops.map(validateStop).filter((stop): stop is RouteStop => stop !== null)
    : [];
  return { id, label, kind: kind.data, kmStart, kmEnd, stops };
}

function validateStop(value: unknown): RouteStop | null {
  if (!isObject(value)) return null;
  const storeId = value['storeId'];
  if (typeof storeId !== 'string' || storeId === '') return null;
  const rawTypes = value['types'];
  const types: LoadType[] = [];
  if (Array.isArray(rawTypes)) {
    for (const token of rawTypes) {
      const parsed = loadTypeSchema.safeParse(token);
      if (parsed.success && !types.includes(parsed.data)) types.push(parsed.data);
    }
  }
  const carts = toInt(value['carts']);
  const done = value['done'] === true;
  return { storeId, types, carts: carts ?? 0, done };
}

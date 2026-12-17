/**
 * Route store: `createStore` (core) plus the Mi Ruta actions (RFC FR-D2).
 * The store owns no DOM and no implicit globals: callers create the instance
 * and pass plain state down as component properties. All mutations go
 * through `createStore.set`, so a persistence adapter (T-022 localStorage,
 * T-023 IndexedDB) saves automatically on every commit.
 */
import { parseTrip } from '@buskplu/domain';
import type { StoreCategory } from './store-catalog.js';
import { storeCatalog } from './store-catalog.js';
import type { PersistenceAdapter, Store } from '../../core/store.js';
import { createStore } from '../../core/store.js';
import type { LoadType } from '@buskplu/schema';
import type { RouteState, RouteStop, RouteTrip } from './route-model.js';
import { emptyRouteState, newTripId, sortTypes } from './route-model.js';

export interface RouteStore extends Store<RouteState> {
  /** Adds a trip, activates it and continues km from the previous kmEnd. */
  createTrip(): void;
  selectTrip(id: string): void;
  /** Replaces the stored trip with the same id (editor echo path). */
  setTrip(trip: RouteTrip): void;
  removeTrip(id: string): void;
  activeTrip(): RouteTrip | null;
  /** Parses a trip description with the domain parser and merges the stops. */
  addStopsFromDescription(text: string): void;
  setStopTypes(index: number, types: readonly LoadType[]): void;
  setStopCarts(index: number, carts: number): void;
  toggleStopDone(index: number): void;
  removeStop(index: number): void;
  setKmStart(km: number): void;
  setKmEnd(km: number): void;
}

const CATALOG: readonly string[] = storeCatalog().map((store) => store.shopId);

const mergeTypes = (current: readonly LoadType[], extra: readonly LoadType[]): LoadType[] =>
  sortTypes([...current, ...extra]);

const isValidIndex = (stops: readonly RouteStop[], index: number): boolean =>
  Number.isInteger(index) && index >= 0 && index < stops.length;

export function createRouteStore(persist?: PersistenceAdapter<RouteState>): RouteStore {
  const store = createStore<RouteState>(emptyRouteState(), persist);

  const updateActive = (mutate: (trip: RouteTrip) => RouteTrip): void => {
    store.set((state: RouteState): RouteState => {
      const index = state.trips.findIndex((trip) => trip.id === state.activeId);
      if (index === -1) return state;
      return {
        ...state,
        trips: state.trips.map((trip, position) => (position === index ? mutate(trip) : trip)),
      };
    });
  };

  const withStops = (mutate: (stops: readonly RouteStop[]) => RouteStop[]): void => {
    updateActive((trip) => ({ ...trip, stops: mutate(trip.stops) }));
  };

  return {
    ...store,

    activeTrip: (): RouteTrip | null => {
      const state = store.get();
      return state.trips.find((trip) => trip.id === state.activeId) ?? null;
    },

    createTrip: (): void => {
      store.set((state: RouteState): RouteState => {
        const previousKmEnd =
          [...state.trips].reverse().find((trip) => trip.kmEnd !== null)?.kmEnd ?? null;
        const trip: RouteTrip = {
          id: newTripId(),
          label: `Viaje ${state.trips.length + 1}`,
          kind: 'ruta',
          kmStart: previousKmEnd,
          kmEnd: null,
          stops: [],
        };
        return { trips: [...state.trips, trip], activeId: trip.id };
      });
    },

    selectTrip: (id: string): void => {
      store.set((state: RouteState): RouteState => {
        if (!state.trips.some((trip) => trip.id === id)) return state;
        return { ...state, activeId: id };
      });
    },

    setTrip: (trip: RouteTrip): void => {
      store.set((state: RouteState): RouteState => {
        if (!state.trips.some((current) => current.id === trip.id)) return state;
        return {
          ...state,
          trips: state.trips.map((current) => (current.id === trip.id ? trip : current)),
        };
      });
    },

    removeTrip: (id: string): void => {
      store.set((state: RouteState): RouteState => {
        const trips = state.trips.filter((trip) => trip.id !== id);
        if (trips.length === state.trips.length) return state;
        const activeId = state.activeId !== id ? state.activeId : (trips[0]?.id ?? null);
        return { trips, activeId };
      });
    },

    addStopsFromDescription: (text: string): void => {
      const parsed = parseTrip(text, CATALOG);
      if (parsed.stops.length === 0) return;
      withStops((stops) => {
        const next = stops.map((stop) => ({ ...stop, types: [...stop.types] }));
        for (const parsedStop of parsed.stops) {
          const existing = next.find((stop) => stop.storeId === parsedStop.id);
          if (existing !== undefined) {
            existing.types = mergeTypes(existing.types, parsedStop.types);
            continue;
          }
          next.push({
            storeId: parsedStop.id,
            types: [...parsedStop.types],
            carts: 0,
            done: false,
          });
        }
        return next;
      });
    },

    setStopTypes: (index: number, types: readonly LoadType[]): void => {
      withStops((stops) => {
        if (!isValidIndex(stops, index)) return [...stops];
        const deduped: LoadType[] = [];
        for (const type of types) {
          if (!deduped.includes(type)) deduped.push(type);
        }
        return stops.map((stop, position) =>
          position === index ? { ...stop, types: deduped } : stop,
        );
      });
    },

    setStopCarts: (index: number, carts: number): void => {
      if (!Number.isInteger(carts) || carts < 0) return;
      withStops((stops) => {
        if (!isValidIndex(stops, index)) return [...stops];
        return stops.map((stop, position) => (position === index ? { ...stop, carts } : stop));
      });
    },

    toggleStopDone: (index: number): void => {
      withStops((stops) => {
        if (!isValidIndex(stops, index)) return [...stops];
        return stops.map((stop, position) =>
          position === index ? { ...stop, done: !stop.done } : stop,
        );
      });
    },

    removeStop: (index: number): void => {
      withStops((stops) => {
        if (!isValidIndex(stops, index)) return [...stops];
        return stops.filter((_, position) => position !== index);
      });
    },

    setKmStart: (km: number): void => {
      updateActive((trip) => {
        if (!Number.isInteger(km) || km < 0) return trip;
        if (trip.kmEnd !== null && km > trip.kmEnd) return trip;
        return { ...trip, kmStart: km };
      });
    },

    setKmEnd: (km: number): void => {
      updateActive((trip) => {
        if (!Number.isInteger(km) || km < 0) return trip;
        if (trip.kmStart !== null && km < trip.kmStart) return trip;
        return { ...trip, kmEnd: km };
      });
    },
  };
}

/** Type-only re-export so hosts can import the catalog shape from one place. */
export type { StoreCategory };

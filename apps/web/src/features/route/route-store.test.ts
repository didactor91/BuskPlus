// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createRouteStore } from './route-store.js';
import { localStorageRouteAdapter, ROUTE_STORAGE_KEY } from './trips-adapter.js';
import type { RouteState } from './route-model.js';

const EMPTY: RouteState = { trips: [], activeId: null };

beforeEach(() => {
  localStorage.removeItem(ROUTE_STORAGE_KEY);
});

describe('route store', () => {
  it('createTrip adds and activates a first trip with a default label', () => {
    const store = createRouteStore();
    store.createTrip();
    const { trips, activeId } = store.get();
    expect(trips).toHaveLength(1);
    expect(trips[0]?.label).toBe('Viaje 1');
    expect(trips[0]?.kind).toBe('ruta');
    expect(trips[0]?.stops).toEqual([]);
    expect(trips[0]?.kmStart).toBeNull();
    expect(trips[0]?.kmEnd).toBeNull();
    expect(activeId).toBe(trips[0]?.id ?? null);
  });

  it('createTrip continues km from the previous trip kmEnd', () => {
    const store = createRouteStore();
    store.createTrip();
    store.setKmEnd(4300);
    store.createTrip();
    const { trips, activeId } = store.get();
    expect(trips).toHaveLength(2);
    expect(trips[0]?.kmEnd).toBe(4300);
    expect(activeId).toBe(trips[1]?.id ?? null);
    expect(trips[1]?.kmStart).toBe(4300);
  });

  it('selectTrip switches the active trip', () => {
    const store = createRouteStore();
    store.createTrip();
    const firstId = store.get().activeId;
    store.createTrip();
    const secondId = store.get().activeId;
    if (!firstId || !secondId) throw new Error('missing trip ids');
    store.selectTrip(firstId);
    expect(store.get().activeId).toBe(firstId);
    store.selectTrip(secondId);
    expect(store.get().activeId).toBe(secondId);
  });

  it('setTrip replaces the trip with the same id and keeps others', () => {
    const store = createRouteStore();
    store.createTrip();
    const id = store.get().activeId;
    if (!id) throw new Error('missing active id');
    const updated = { ...store.get().trips[0]!, label: 'Lleida' };
    store.setTrip(updated);
    expect(store.get().trips[0]?.label).toBe('Lleida');
    expect(store.get().activeId).toBe(id);
  });

  it('setStopTypes, setStopCarts and toggleStopDone edit the active trip stops', () => {
    const store = createRouteStore();
    store.createTrip();
    store.addStopsFromDescription('28 (V) + 19 (T)');
    store.setStopTypes(0, ['S', 'V']);
    store.setStopCarts(1, 3);
    store.toggleStopDone(1);
    const stops = store.get().trips[0]?.stops ?? [];
    expect(stops[0]?.types).toEqual(['S', 'V']);
    expect(stops[1]?.carts).toBe(3);
    expect(stops[1]?.done).toBe(true);
  });

  it('removeStop drops the stop and renumbers positions implicitly by order', () => {
    const store = createRouteStore();
    store.createTrip();
    store.addStopsFromDescription('28, 19, B5');
    store.removeStop(1);
    const stops = store.get().trips[0]?.stops ?? [];
    expect(stops.map((stop) => stop.storeId)).toEqual(['28', 'B5']);
  });

  it('addStopsFromDescription expands abbreviations and dedupes repeats', () => {
    const store = createRouteStore();
    store.createTrip();
    store.addStopsFromDescription('28 (V)');
    store.addStopsFromDescription('28 (T) 19');
    const stops = store.get().trips[0]?.stops ?? [];
    expect(stops.map((stop) => stop.storeId)).toEqual(['28', '19']);
    expect(stops[0]?.types).toEqual(['S', 'V', 'C', 'P']);
  });

  it('setKmStart and setKmEnd only accept integers ≥ 0 with kmEnd ≥ kmStart', () => {
    const store = createRouteStore();
    store.createTrip();
    store.setKmStart(1000);
    expect(store.get().trips[0]?.kmStart).toBe(1000);
    store.setKmEnd(900);
    expect(store.get().trips[0]?.kmEnd).toBeNull();
    store.setKmEnd(1500);
    expect(store.get().trips[0]?.kmEnd).toBe(1500);
    store.setKmStart(-5);
    expect(store.get().trips[0]?.kmStart).toBe(1000);
  });

  it('removeTrip drops the trip and activates the remaining first one', () => {
    const store = createRouteStore();
    store.createTrip();
    const firstId = store.get().activeId;
    store.createTrip();
    const secondId = store.get().activeId;
    if (!firstId || !secondId) throw new Error('missing trip ids');
    store.removeTrip(secondId);
    expect(store.get().trips).toHaveLength(1);
    expect(store.get().activeId).toBe(firstId);
    store.removeTrip(firstId);
    expect(store.get()).toEqual(EMPTY);
  });
});

describe('localStorage adapter', () => {
  it('round-trips state through localStorage on every set', async () => {
    const adapter = localStorageRouteAdapter();
    const store = createRouteStore(adapter);
    store.createTrip();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const raw = localStorage.getItem(ROUTE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = raw !== null ? (JSON.parse(raw) as RouteState) : null;
    expect(parsed?.trips).toHaveLength(1);
    expect(parsed?.activeId).toBe(store.get().activeId);
  });

  it('hydrate restores persisted state', async () => {
    localStorage.setItem(
      ROUTE_STORAGE_KEY,
      JSON.stringify({
        trips: [
          {
            id: 't1',
            label: 'Viaje 1',
            kind: 'ruta',
            kmStart: 500,
            kmEnd: null,
            stops: [{ storeId: '28', types: ['V'], carts: 2, done: true }],
          },
        ],
        activeId: 't1',
      }),
    );
    const store = createRouteStore(localStorageRouteAdapter());
    await store.hydrate();
    const trip = store.get().trips[0];
    expect(trip?.kmStart).toBe(500);
    expect(trip?.stops[0]?.carts).toBe(2);
    expect(store.get().activeId).toBe('t1');
  });

  it('falls back to the initial state on corrupted JSON', async () => {
    localStorage.setItem(ROUTE_STORAGE_KEY, '{oops');
    const store = createRouteStore(localStorageRouteAdapter());
    await store.hydrate();
    expect(store.get()).toEqual(EMPTY);
  });

  it('drops persisted trips that fail validation instead of crashing', async () => {
    localStorage.setItem(
      ROUTE_STORAGE_KEY,
      JSON.stringify({
        trips: [
          { id: 'bad', label: 'X', kind: 'no-existe', kmStart: -3, kmEnd: null, stops: [] },
          { id: 'ok', label: 'Viaje 2', kind: 'ruta', kmStart: 10, kmEnd: null, stops: [] },
        ],
        activeId: 'ok',
      }),
    );
    const store = createRouteStore(localStorageRouteAdapter());
    await store.hydrate();
    expect(store.get().trips.map((trip) => trip.id)).toEqual(['ok']);
  });
});

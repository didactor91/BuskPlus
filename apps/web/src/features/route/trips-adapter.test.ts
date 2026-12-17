// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import { idbDelete, indexedDbAdapter } from '../../storage/indexeddb.js';
import { ROUTE_STORAGE_KEY, routeAdapter } from './trips-adapter.js';
import type { RouteState } from './route-model.js';

const state: RouteState = {
  trips: [
    {
      id: 't1',
      label: 'Viaje 1',
      kind: 'ruta',
      kmStart: 100,
      kmEnd: null,
      stops: [{ storeId: '01', types: ['V'], carts: 2, done: false }],
    },
  ],
  activeId: 't1',
};

describe('routeAdapter (IndexedDB + legacy mirror)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await idbDelete('trips', ROUTE_STORAGE_KEY);
  });

  it('saves to IndexedDB and reads back from it even without the legacy key', async () => {
    const adapter = routeAdapter();
    await adapter.save(state);
    localStorage.removeItem(ROUTE_STORAGE_KEY);
    expect(await adapter.load()).toEqual(state);
  });

  it('migrates a legacy localStorage snapshot into IndexedDB', async () => {
    localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(state));
    const loaded = await routeAdapter().load();
    expect(loaded).toEqual(state);
    const raw = await indexedDbAdapter<RouteState>({
      store: 'trips',
      key: ROUTE_STORAGE_KEY,
      validate: (v) => v as RouteState,
    }).load();
    expect(raw).toEqual(state);
  });

  it('mirrors saves to the legacy key and rejects corrupted snapshots', async () => {
    await routeAdapter().save(state);
    expect(JSON.parse(localStorage.getItem(ROUTE_STORAGE_KEY) ?? 'null')).toEqual(state);
    await idbDelete('trips', ROUTE_STORAGE_KEY);
    localStorage.setItem(ROUTE_STORAGE_KEY, '{oops');
    expect(await routeAdapter().load()).toBeNull();
  });
});

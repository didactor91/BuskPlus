import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbClear, idbDelete, indexedDbAdapter } from './indexeddb.js';
import type { PersistenceAdapter } from '../core/store.js';

interface Snapshot {
  readonly value: string;
}

const validate = (raw: unknown): Snapshot | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = (raw as { value?: unknown }).value;
  return typeof value === 'string' ? { value } : null;
};

const makeAdapter = (
  store: 'trips' | 'plans' | 'settings' | 'outbox',
): PersistenceAdapter<Snapshot> => indexedDbAdapter<Snapshot>({ store, key: 'state', validate });

describe('indexedDbAdapter', () => {
  it('saves and loads a snapshot for every object store of TDD §5.3', async () => {
    for (const store of ['trips', 'plans', 'settings', 'outbox'] as const) {
      const adapter = makeAdapter(store);
      await adapter.save({ value: `estado-${store}` });
      expect(await adapter.load()).toEqual({ value: `estado-${store}` });
      await idbClear(store);
    }
  });

  it('returns null when nothing has been stored yet', async () => {
    await idbClear('trips');
    expect(await makeAdapter('trips').load()).toBeNull();
  });

  it('falls back to null when the persisted value fails validation', async () => {
    await idbClear('plans');
    const rejecting = indexedDbAdapter<Snapshot>({
      store: 'plans',
      key: 'state',
      validate: () => null,
    });
    await rejecting.save({ value: 'ok' });
    expect(await rejecting.load()).toBeNull();
  });

  it('idbDelete removes one key so the next load is empty', async () => {
    await idbClear('settings');
    const adapter = makeAdapter('settings');
    await adapter.save({ value: 'borrable' });
    expect(await adapter.load()).toEqual({ value: 'borrable' });
    await idbDelete('settings', 'state');
    expect(await adapter.load()).toBeNull();
  });

  it('idbClear empties the store without dropping the database', async () => {
    const adapter = makeAdapter('outbox');
    await adapter.save({ value: 'a' });
    await idbClear('outbox');
    expect(await adapter.load()).toBeNull();
    await adapter.save({ value: 'b' });
    expect(await adapter.load()).toEqual({ value: 'b' });
  });

  it('keeps separate keys independent inside one store', async () => {
    await idbClear('trips');
    const other = indexedDbAdapter<Snapshot>({ store: 'trips', key: 'other', validate });
    expect(await other.load()).toBeNull();
    await other.save({ value: 'otra-clave' });
    expect(await other.load()).toEqual({ value: 'otra-clave' });
    expect(await makeAdapter('trips').load()).toBeNull();
    await idbClear('trips');
  });
});

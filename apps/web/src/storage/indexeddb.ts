/**
 * IndexedDB persistence adapters (T-023, TDD §5.1 + §5.3).
 *
 * One database, four object stores — `trips`, `plans`, `settings`, `outbox` —
 * created together on upgrade. The generic adapter implements the core
 * `PersistenceAdapter` interface over one store/key pair: feature modules
 * supply the structural validation boundary so corrupted or stale data falls
 * back to the initial state instead of crashing the app. `idbDelete` and
 * `idbClear` cover the record-level cleanup the stores may need.
 *
 * Snapshot values are stored as plain (structured-cloneable) objects. When
 * IndexedDB is unavailable the adapter degrades silently like the localStorage
 * adapter of T-022: load resolves null, save is a no-op.
 */

import type { PersistenceAdapter } from '../core/store.js';

export const BUSKPLU_DB_NAME = 'buskplu';
export const BUSKPLU_DB_VERSION = 1;

export type BuskpluObjectStore = 'trips' | 'plans' | 'settings' | 'outbox';

const OBJECT_STORES: readonly BuskpluObjectStore[] = ['trips', 'plans', 'settings', 'outbox'];

export interface IndexedDbAdapterOptions<T> {
  /** Target object store of TDD §5.3. */
  readonly store: BuskpluObjectStore;
  /** Key inside the store; one snapshot per key. */
  readonly key: string;
  /** Validation boundary for everything read back; null rejects the value. */
  readonly validate: (value: unknown) => T | null;
}

/** Resolves the database once and reuses it; null when IndexedDB is unavailable. */
let openPromise: Promise<IDBDatabase | null> | null = null;

const openDatabase = (): Promise<IDBDatabase | null> => {
  if (openPromise !== null) return openPromise;
  openPromise = new Promise((resolve) => {
    const factory = globalThis.indexedDB;
    if (factory === undefined || typeof factory.open !== 'function') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(BUSKPLU_DB_NAME, BUSKPLU_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of OBJECT_STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return openPromise;
};

const withStore = async <T>(
  store: BuskpluObjectStore,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => IDBRequest,
): Promise<T | null> => {
  const db = await openDatabase();
  if (db === null) return null;
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = run(tx.objectStore(store));
      request.onsuccess = () => resolve(request.result as T | null);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  } catch {
    return null;
  }
};

const putSnapshot = async (
  store: BuskpluObjectStore,
  key: string,
  value: unknown,
): Promise<void> => {
  await withStore(store, 'readwrite', (objectStore) => objectStore.put(value, key));
};

const getSnapshot = async (store: BuskpluObjectStore, key: string): Promise<unknown | null> => {
  const value = await withStore<unknown>(store, 'readonly', (objectStore) => objectStore.get(key));
  return value === undefined ? null : value;
};

/** Generic `PersistenceAdapter` over one IndexedDB store/key pair. */
export function indexedDbAdapter<T>(options: IndexedDbAdapterOptions<T>): PersistenceAdapter<T> {
  const { store, key, validate } = options;
  return {
    load: async (): Promise<T | null> => {
      const raw = await getSnapshot(store, key);
      if (raw === null) return null;
      return validate(raw);
    },
    save: async (state: T): Promise<void> => {
      await putSnapshot(store, key, state);
    },
  };
}

/** Removes one key of an object store (delete as needed). */
export const idbDelete = async (store: BuskpluObjectStore, key: string): Promise<void> => {
  await withStore(store, 'readwrite', (objectStore) => objectStore.delete(key));
};

/** Empties a whole object store (clear as needed). */
export const idbClear = async (store: BuskpluObjectStore): Promise<void> => {
  await withStore(store, 'readwrite', (objectStore) => objectStore.clear());
};

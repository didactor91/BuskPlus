import { describe, expect, it } from 'vitest';
import { createStore, type PersistenceAdapter } from './store.js';

interface AppState {
  count: number;
  label: string;
}

describe('createStore', () => {
  it('returns the initial state with get()', () => {
    const store = createStore<AppState>({ count: 0, label: '' });
    expect(store.get()).toEqual({ count: 0, label: '' });
  });

  it('applies a partial update with set()', () => {
    const store = createStore<AppState>({ count: 0, label: 'a' });
    store.set({ count: 3 });
    expect(store.get()).toEqual({ count: 3, label: 'a' });
  });

  it('applies an updater function with set()', () => {
    const store = createStore<AppState>({ count: 1, label: '' });
    store.set((current) => ({ ...current, count: current.count + 2 }));
    expect(store.get().count).toBe(3);
  });

  it('notifies subscribers on set() and stops after unsubscribe', () => {
    const store = createStore<AppState>({ count: 0, label: '' });
    const seen: AppState[] = [];
    const stop = store.subscribe((state) => seen.push(state));
    store.set({ count: 1 });
    expect(seen).toEqual([{ count: 1, label: '' }]);
    stop();
    store.set({ count: 2 });
    expect(seen).toEqual([{ count: 1, label: '' }]);
  });

  it('passes the previous state to subscribers', () => {
    const store = createStore<AppState>({ count: 0, label: '' });
    const pairs: Array<{ prev: number; next: number }> = [];
    store.subscribe((state, prev) => pairs.push({ prev: prev.count, next: state.count }));
    store.set({ count: 5 });
    expect(pairs).toEqual([{ prev: 0, next: 5 }]);
  });

  it('only notifies a selected slice when its derived value changes', () => {
    const store = createStore<AppState>({ count: 0, label: '' });
    const counts: number[] = [];
    const labels: string[] = [];
    store.select(
      (state) => state.count,
      (value) => counts.push(value),
    );
    store.select(
      (state) => state.label,
      (value) => labels.push(value),
    );
    store.set({ count: 4 });
    expect(counts).toEqual([4]);
    expect(labels).toEqual([]);
  });

  it('hydrates from a persistence adapter and saves updates', async () => {
    const saved: AppState[] = [];
    const adapter: PersistenceAdapter<AppState> = {
      load: () => Promise.resolve({ count: 7, label: 'restored' }),
      save: (state) => {
        saved.push(state);
        return Promise.resolve();
      },
    };
    const store = createStore<AppState>({ count: 0, label: '' }, adapter);
    await store.hydrate();
    expect(store.get()).toEqual({ count: 7, label: 'restored' });
    store.set({ count: 8 });
    expect(saved).toEqual([{ count: 8, label: 'restored' }]);
  });

  it('keeps the initial state when the adapter has no persisted data', async () => {
    const adapter: PersistenceAdapter<AppState> = {
      load: () => Promise.resolve(null),
      save: () => Promise.resolve(),
    };
    const store = createStore<AppState>({ count: 0, label: '' }, adapter);
    await store.hydrate();
    expect(store.get()).toEqual({ count: 0, label: '' });
  });
});

/**
 * createStore<T>(): minimal observable store (TDD §5.1).
 * get(), set() (partial or updater), subscribe(), select() and hydrate()
 * through a pluggable persistence adapter. The IndexedDB adapter lands in
 * T-023; nothing here touches IO itself. No implicit global state: callers
 * own the instance and pass plain state down as component properties.
 */

export interface PersistenceAdapter<T> {
  /** Return persisted state or null when nothing is stored yet. */
  load(): Promise<T | null>;
  /** Persist the given state snapshot. */
  save(state: T): Promise<void>;
}

type UpdateFn<T> = (current: T) => T;
type Update<T> = Partial<T> | UpdateFn<T>;

export interface Store<T extends object> {
  get(): T;
  set(update: Update<T>): void;
  /** Subscribe to every change; returns an unsubscribe function. */
  subscribe(listener: (state: T, prev: T) => void): () => void;
  /** Subscribe to one derived slice; fires only when `value !== prev`. */
  select<S>(
    selector: (state: T) => S,
    listener: (value: S, prev: S) => void,
  ): () => void;
  /** Pull persisted state once (fire-and-forget save on later sets). */
  hydrate(): Promise<void>;
}

export function createStore<T extends object>(
  initial: T,
  persist?: PersistenceAdapter<T>,
): Store<T> {
  let state: T = initial;
  const subscribers = new Set<(state: T, prev: T) => void>();

  const subscribeToStore = (listener: (state: T, prev: T) => void): (() => void) => {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  };

  const isUpdater = (update: Update<T>): update is UpdateFn<T> =>
    typeof update === 'function';

  const commit = (next: T, prev: T): void => {
    if (next === state) return;
    state = next;
    for (const listener of subscribers) listener(state, prev);
    if (persist) void persist.save(state);
  };

  return {
    get: (): T => state,

    set: (update: Update<T>): void => {
      const prev = state;
      const next = isUpdater(update) ? update(prev) : { ...prev, ...update };
      commit(next as T, prev);
    },

    subscribe: (listener: (state: T, prev: T) => void): (() => void) =>
      subscribeToStore(listener),

    select: <S>(selector: (state: T) => S, listener: (value: S, prev: S) => void): (() => void) => {
      let current = selector(state);
      return subscribeToStore((next: T) => {
        const value = selector(next);
        if (current === value) return;
        const previous = current;
        current = value;
        listener(value, previous);
      });
    },

    hydrate: async (): Promise<void> => {
      if (!persist) return;
      const persisted = await persist.load();
      if (persisted !== null && persisted !== undefined) {
        const prev = state;
        state = persisted;
        for (const listener of subscribers) listener(state, prev);
      }
    },
  };
}

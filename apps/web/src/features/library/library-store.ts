/**
 * Library store: `createStore` (core) plus the Guardadas actions (T-023).
 * The store owns no DOM: callers create the instance and pass plain state
 * down as component properties. Every mutation goes through
 * `createStore.set`, so the IndexedDB `settings` adapter saves on commit.
 */
import type { PersistenceAdapter, Store } from '../../core/store.js';
import { createStore } from '../../core/store.js';
import type { LibraryState, SavedItem } from './library-model.js';
import { emptyLibraryState } from './library-model.js';

export interface LibraryStore extends Store<LibraryState> {
  /** Adds a saved item on top of the list (v11 `unshift` parity). */
  addItem(item: SavedItem): void;
  /** Replaces an item with the same id (re-save of the same name). */
  replaceItem(item: SavedItem): void;
  removeItem(id: string): void;
}

export function createLibraryStore(persist?: PersistenceAdapter<LibraryState>): LibraryStore {
  const store = createStore<LibraryState>(emptyLibraryState(), persist);

  return {
    ...store,

    addItem: (item: SavedItem): void => {
      store.set((state) => ({ items: [item, ...state.items] }));
    },

    replaceItem: (item: SavedItem): void => {
      store.set((state) => ({
        items: state.items.some((current) => current.id === item.id)
          ? state.items.map((current) => (current.id === item.id ? item : current))
          : [item, ...state.items],
      }));
    },

    removeItem: (id: string): void => {
      store.set((state) => ({
        items: state.items.filter((item) => item.id !== id),
      }));
    },
  };
}

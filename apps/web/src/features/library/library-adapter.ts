/**
 * Persistence adapter for the Guardadas catalog (T-023): a snapshot under
 * the `settings` object store of TDD §5.3 (the generic key/value bucket;
 * live route state lives in `trips`, weekly templates in `plans`). Read-back
 * goes through the `parseLibraryState` validation boundary.
 */
import { indexedDbAdapter } from '../../storage/indexeddb.js';
import type { PersistenceAdapter } from '../../core/store.js';
import type { LibraryState } from './library-model.js';
import { parseLibraryState } from './library-model.js';

export const indexedDbLibraryAdapter = (): PersistenceAdapter<LibraryState> =>
  indexedDbAdapter<LibraryState>({
    store: 'settings',
    key: 'library',
    validate: parseLibraryState,
  });

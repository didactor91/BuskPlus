/**
 * Plan store: `createStore` (core) plus the weekly template actions (T-023,
 * RFC FR-D3). The store owns no DOM and no implicit globals: callers create
 * the instance and pass plain state down as component properties. Every
 * mutation goes through `createStore.set`, so the IndexedDB `plans` adapter
 * saves automatically on every commit.
 */
import type { PersistenceAdapter, Store } from '../../core/store.js';
import { createStore } from '../../core/store.js';
import type { RouteTrip } from '../route/route-model.js';
import type { PlanEntry, PlanWeek, Weekday } from './plan-model.js';
import { emptyPlanWeek, entryFromTrip, planKey } from './plan-model.js';
import type { Shift } from '@buskplu/schema';

export interface PlanStore extends Store<PlanWeek> {
  /** Saves the given route trip as a template of the chosen day/shift. */
  addTemplate(trip: RouteTrip, day: Weekday, shift: Shift): void;
  /** Replaces the whole weekly template with an empty one. */
  clearAll(): void;
}

const appendEntry = (
  entries: PlanWeek['entries'],
  key: string,
  entry: PlanEntry,
): PlanWeek['entries'] => ({
  ...entries,
  [key]: [...(entries[key] ?? []), entry],
});

export function createPlanStore(persist?: PersistenceAdapter<PlanWeek>): PlanStore {
  const store = createStore<PlanWeek>(emptyPlanWeek(), persist);

  return {
    ...store,

    addTemplate: (trip: RouteTrip, day: Weekday, shift: Shift): void => {
      store.set((state: PlanWeek): PlanWeek => ({
        ...state,
        day,
        shift,
        entries: appendEntry(state.entries, planKey(day, shift), entryFromTrip(trip)),
      }));
    },

    clearAll: (): void => {
      store.set(() => emptyPlanWeek());
    },
  };
}

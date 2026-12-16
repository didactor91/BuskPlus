/**
 * Persistence adapter for the plan store (T-023): a snapshot of the weekly
 * template under the `plans` object store of TDD §5.3. Everything read back
 * goes through the `parsePlanWeek` validation boundary of the plan model.
 */
import { indexedDbAdapter } from '../../storage/indexeddb.js';
import type { PersistenceAdapter } from '../../core/store.js';
import type { PlanWeek } from './plan-model.js';
import { parsePlanWeek } from './plan-model.js';

export const indexedDbPlanAdapter = (): PersistenceAdapter<PlanWeek> =>
  indexedDbAdapter<PlanWeek>({ store: 'plans', key: 'state', validate: parsePlanWeek });

/**
 * T-106 · shared fixtures for the api client tests. Kept out of the test
 * files so each spec reads the request flow, not the payload plumbing.
 */
import type {
  CloseTripInput,
  CreatePlanTemplateInput,
  CreateTripInput,
  SyncMutation,
  UpdateTripInput,
} from './contracts.js';

const UUID = '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b';

export const createTripInput = (): CreateTripInput => ({
  id: UUID,
  truckId: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7c',
  tripDate: '2026-01-02',
  kmStart: 120,
  stops: [],
});

export const patchTripInput = (): UpdateTripInput => ({
  version: 2,
  kmStart: 125,
  stops: [],
});

export const closeTripInput = (): CloseTripInput => ({ kmEnd: 320 });

export const createPlanTemplateInput = (): CreatePlanTemplateInput => ({
  clientId: UUID,
  name: 'Setmana 1',
  trips: [],
});

export const syncMutationCreate = (): SyncMutation => ({
  id: UUID,
  tripId: UUID,
  type: 'trip.create',
  payload: {
    truckId: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7c',
    tripDate: '2026-01-02',
    kmStart: 120,
  },
});

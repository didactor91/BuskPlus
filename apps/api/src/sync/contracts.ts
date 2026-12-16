/**
 * T-105 · sync contracts (TDD §5.3 + ADR-007): an outbox batch of trip
 * mutations, each carrying its own UUIDv7 idempotency key, with per-operation
 * results so a replay never duplicates anything.
 */
import { z } from 'zod';

import { closeTripInputSchema, createTripInputSchema, updateTripInputSchema } from '../trips';

/** Outbox payloads reuse the trip route schemas; the create key is `tripId`. */
const createPayloadSchema = createTripInputSchema.omit({ id: true });

const mutationBase = {
  id: z.uuidv7(),
  tripId: z.uuidv7(),
} as const;

const tripCreateMutation = z
  .object({ ...mutationBase, type: z.literal('trip.create'), payload: createPayloadSchema })
  .strict();
const tripUpdateMutation = z
  .object({ ...mutationBase, type: z.literal('trip.update'), payload: updateTripInputSchema })
  .strict();
const tripCloseMutation = z
  .object({ ...mutationBase, type: z.literal('trip.close'), payload: closeTripInputSchema })
  .strict();

export const syncMutationSchema = z.discriminatedUnion('type', [
  tripCreateMutation,
  tripUpdateMutation,
  tripCloseMutation,
]);
export type SyncMutation = z.infer<typeof syncMutationSchema>;
export type SyncMutationType = SyncMutation['type'];

export const syncRequestSchema = z
  .object({ mutations: z.array(syncMutationSchema).max(200) })
  .strict()
  .check((ctx) => {
    if (ctx.value.mutations.length === 0) {
      ctx.issues.push({
        code: 'custom',
        input: ctx.value.mutations,
        path: ['mutations'],
        message: 'the batch must contain at least one mutation',
      });
    }
  });
export type SyncRequest = z.infer<typeof syncRequestSchema>;

/** Per-operation outcome (ADR-007): the batch never aborts as a whole. */
export type SyncOpStatus = 'applied' | 'duplicate' | 'conflict' | 'rejected';

export interface SyncOpResult {
  readonly id: string;
  readonly tripId: string;
  readonly type: SyncMutationType;
  readonly status: SyncOpStatus;
  /** Stable error code for `conflict`/`rejected` results. */
  readonly code?: string;
  readonly detail?: string;
  /** Trip version after an `applied`/`duplicate` mutation. */
  readonly version?: number;
  /** Current trip version for `conflict` results. */
  readonly currentVersion?: number;
}

export interface SyncResponse {
  readonly results: readonly SyncOpResult[];
}

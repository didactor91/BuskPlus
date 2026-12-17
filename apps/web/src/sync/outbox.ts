/**
 * T-106 · offline outbox persistence (TDD §5.3): queued mutations survive in
 * the IndexedDB `outbox` store as one snapshot under a fixed key, reusing the
 * generic `PersistenceAdapter` machinery of `apps/web/src/storage`.
 *
 * Every record carries a UUIDv7 idempotency key (`id`) generated once at
 * enqueue time and reused verbatim across retries, so a replay of the batch
 * is answered `duplicate` by the server instead of writing twice. Attempts
 * and the next-attempt instant ride along for the exponential backoff of the
 * sync engine. Records read back pass a structural validation boundary:
 * corrupted entries are dropped but valid ones always survive.
 */
import { indexedDbAdapter } from '../storage/indexeddb.js';
import type {
  CloseTripInput,
  CreateTripSyncPayload,
  SyncMutationType,
  UpdateTripInput,
} from '../api/contracts.js';
import { createUuidV7, isUuidV7 } from './uuid7.js';

/** Fixed key of the queue snapshot inside the `outbox` object store. */
export const OUTBOX_SNAPSHOT_KEY = 'buskplu-outbox';

interface OutboxRecordCommon {
  /** UUIDv7 idempotency key; stable across retries (TDD §5.3). */
  readonly id: string;
  readonly tripId: string;
  readonly queuedAt: number;
  /** Failed flush attempts so far (backoff exponent). */
  readonly attempts: number;
  /** Earliest instant the engine sends the mutation again; 0 = due now. */
  readonly nextAttemptAt: number;
}

export interface OutboxCreateRecord extends OutboxRecordCommon {
  readonly type: 'trip.create';
  readonly payload: CreateTripSyncPayload;
}

export interface OutboxUpdateRecord extends OutboxRecordCommon {
  readonly type: 'trip.update';
  readonly payload: UpdateTripInput;
}

export interface OutboxCloseRecord extends OutboxRecordCommon {
  readonly type: 'trip.close';
  readonly payload: CloseTripInput;
}

export type OutboxRecord = OutboxCreateRecord | OutboxUpdateRecord | OutboxCloseRecord;

export type OutboxEnqueueInput =
  | {
      readonly type: 'trip.create';
      readonly tripId: string;
      readonly payload: CreateTripSyncPayload;
    }
  | { readonly type: 'trip.update'; readonly tripId: string; readonly payload: UpdateTripInput }
  | { readonly type: 'trip.close'; readonly tripId: string; readonly payload: CloseTripInput };

/** Result of a failed flush: per-record attempts plus the next attempt time. */
export interface OutboxBackoffEntry {
  readonly id: string;
  readonly attempts: number;
  readonly nextAttemptAt: number;
}

export interface OutboxPersistence {
  load(): Promise<readonly OutboxRecord[]>;
  save(records: readonly OutboxRecord[]): Promise<void>;
}

const MUTATION_TYPES: readonly SyncMutationType[] = ['trip.create', 'trip.update', 'trip.close'];

const isRecordObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isPayloadObject = (value: unknown): value is Record<string, unknown> =>
  isRecordObject(value) && Object.keys(value).length > 0;

const isFiniteInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isOutboxRecord = (value: unknown): value is OutboxRecord => {
  if (!isRecordObject(value)) return false;
  const { id, tripId, type, payload, queuedAt, attempts, nextAttemptAt } = value;
  if (!isUuidV7(id) || !isUuidV7(tripId)) return false;
  if (MUTATION_TYPES.find((candidate) => candidate === type) === undefined) return false;
  if (!isPayloadObject(payload)) return false;
  return isFiniteInt(queuedAt) && isFiniteInt(attempts) && isFiniteInt(nextAttemptAt);
};

/** Validation boundary: valid records survive, invalid entries are dropped. */
export function parseOutboxRecords(raw: unknown): readonly OutboxRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isOutboxRecord);
}

/** Adapter over the IndexedDB `outbox` store of TDD §5.3. */
export function createOutboxPersistence(): OutboxPersistence {
  const adapter = indexedDbAdapter<{ readonly records: readonly OutboxRecord[] }>({
    store: 'outbox',
    key: OUTBOX_SNAPSHOT_KEY,
    validate: (raw) => ({
      records: parseOutboxRecords(isRecordObject(raw) ? raw['records'] : raw),
    }),
  });
  return {
    load: async () => (await adapter.load())?.records ?? [],
    save: (records) => adapter.save({ records }),
  };
}

type OutboxLock = <T>(run: () => Promise<T>) => Promise<T>;

const defaultLock: OutboxLock = (run) => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks !== undefined && locks !== null) {
    return locks.request('buskplu-outbox', () => run());
  }
  return run();
};

export interface OutboxDeps {
  readonly persistence?: OutboxPersistence;
  readonly now?: () => number;
  readonly uuid?: () => string;
  /** Cross-tab critical-section lock; defaults to the Web Locks API. */
  readonly lock?: OutboxLock;
}

export interface Outbox {
  /** Queues one mutation with a fresh UUIDv7 idempotency key. */
  enqueue(input: OutboxEnqueueInput): Promise<OutboxRecord>;
  records(): Promise<readonly OutboxRecord[]>;
  count(): Promise<number>;
  /** Records whose next attempt time has arrived, in enqueue (FIFO) order. */
  due(nowMs?: number): Promise<readonly OutboxRecord[]>;
  remove(id: string): Promise<void>;
  /** Persists new attempt counts and next-attempt instants after a failure. */
  reschedule(entries: readonly OutboxBackoffEntry[]): Promise<void>;
  clear(): Promise<void>;
}

export function createOutbox(deps: OutboxDeps = {}): Outbox {
  const persistence = deps.persistence ?? createOutboxPersistence();
  const now = deps.now ?? (() => Date.now());
  const uuid = deps.uuid ?? (() => createUuidV7());
  const lock = deps.lock ?? defaultLock;

  // All mutations of the snapshot are serialized so concurrent enqueues
  // never lose a record to a read-modify-write race, inside this instance
  // (promise chain) and across tabs (shared lock over the fixed snapshot key).
  let chain: Promise<unknown> = Promise.resolve();
  const serialized = <T>(operation: () => Promise<T>): Promise<T> => {
    const guarded = (): Promise<T> => lock(operation);
    const run = chain.then(guarded, guarded);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const withRecords = async (
    mutate: (records: OutboxRecord[]) => OutboxRecord[],
  ): Promise<void> => {
    const records = mutate([...(await persistence.load())]);
    await persistence.save(records);
  };

  return {
    enqueue: (input) =>
      serialized(async () => {
        if (!isUuidV7(input.tripId)) {
          throw new Error('outbox: tripId must be a UUIDv7 (the server rejects other versions)');
        }
        const base = {
          id: uuid(),
          tripId: input.tripId,
          queuedAt: now(),
          attempts: 0,
          nextAttemptAt: 0,
        };
        const record: OutboxRecord =
          input.type === 'trip.create'
            ? { ...base, type: 'trip.create', payload: input.payload }
            : input.type === 'trip.update'
              ? { ...base, type: 'trip.update', payload: input.payload }
              : { ...base, type: 'trip.close', payload: input.payload };
        await withRecords((records) => [...records, record]);
        return record;
      }),

    records: () => persistence.load(),

    count: async () => (await persistence.load()).length,

    due: async (nowMs = now()) =>
      (await persistence.load()).filter((r) => r.nextAttemptAt <= nowMs),

    remove: (id) => serialized(() => withRecords((records) => records.filter((r) => r.id !== id))),

    reschedule: (entries) =>
      serialized(() =>
        withRecords((records) =>
          records.map((record) => {
            const entry = entries.find((candidate) => candidate.id === record.id);
            return entry === undefined
              ? record
              : {
                  ...record,
                  attempts: entry.attempts,
                  nextAttemptAt: entry.nextAttemptAt,
                };
          }),
        ),
      ),

    clear: () => serialized(() => withRecords(() => [])),
  };
}

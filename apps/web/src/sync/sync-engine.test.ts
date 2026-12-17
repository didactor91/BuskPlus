/**
 * T-106 · sync engine tests (TDD §5.3 + ADR-007): outbox flush round trip,
 * idempotency key reuse across retries, exponential backoff, offline
 * queueing with an `online` reconnect, and conflict/duplicate/rejected
 * surfacing resolved by `version` — never silently dropped.
 */
// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';

import type { SyncOpResult, SyncRequest, SyncResponse } from '../api/contracts.js';
import { ApiNetworkError } from '../api/errors.js';
import { idbClear } from '../storage/indexeddb.js';
import { createOutbox, type Outbox } from './outbox.js';
import {
  createSyncEngine,
  type FlushResult,
  type FlushSummary,
  type SyncApi,
} from './sync-engine.js';
import { createUuidV7 } from './uuid7.js';

const TRIP_ID = createUuidV7();
const TRUCK_ID = '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7c';

const createPayload = () => ({ truckId: TRUCK_ID, tripDate: '2026-01-02', kmStart: 120 });

const appliedResult = (mutation: SyncRequest['mutations'][number], version = 1): SyncOpResult => ({
  id: mutation.id,
  tripId: mutation.tripId,
  type: mutation.type,
  status: 'applied',
  version,
});

/** Scriptable api: the test answers per request, or throws. */
const makeApi = (
  respond: (request: SyncRequest) => SyncResponse | { error: unknown },
): {
  api: SyncApi;
  calls: SyncRequest[];
} => {
  const calls: SyncRequest[] = [];
  const api: SyncApi = {
    sync: async (request) => {
      calls.push(request);
      const scripted = respond(request);
      if (typeof scripted === 'object' && scripted !== null && 'error' in scripted) {
        throw scripted.error;
      }
      return scripted;
    },
  };
  return { api, calls };
};

/** Controllable backoff: records requested delays and releases one at a
 * time, advancing a simulated clock by the awaited delay (the engine gates
 * retries on `nextAttemptAt`, so time must move with the backoff). */
const makeBackoff = () => {
  const delays: number[] = [];
  const pending: (() => void)[] = [];
  let clock = Date.now();
  return {
    now: (): number => clock,
    delay: (ms: number): Promise<void> => {
      delays.push(ms);
      return new Promise<void>((resolve) => {
        pending.push(() => {
          clock += ms;
          resolve();
        });
      });
    },
    delays,
    releaseNext: () => {
      const fire = pending.shift();
      fire?.();
    },
  };
};

/** Lets async chains (IndexedDB IO + retry callbacks) drain between steps. */
const settle = async (ticks = 10): Promise<void> => {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};

const enqueueCreate = async (outbox: Outbox, tripId: string = TRIP_ID): Promise<void> => {
  await outbox.enqueue({ type: 'trip.create', tripId, payload: createPayload() });
};

const expectFlushed = (result: FlushResult): Extract<FlushResult, { kind: 'flushed' }> => {
  if (result.kind !== 'flushed') throw new Error(`expected a flushed result, got ${result.kind}`);
  return result;
};

const expectFailed = (result: FlushResult): Extract<FlushResult, { kind: 'failed' }> => {
  if (result.kind !== 'failed') throw new Error(`expected a failed result, got ${result.kind}`);
  return result;
};

const offlineError = (): { error: unknown } => ({
  error: new ApiNetworkError(new TypeError('offline')),
});

interface EngineFixture {
  readonly calls: SyncRequest[];
  readonly outbox: Outbox;
  readonly backoff: ReturnType<typeof makeBackoff>;
  readonly engine: ReturnType<typeof createSyncEngine>;
}

const makeEngine = (
  options: {
    respond: (request: SyncRequest) => SyncResponse | { error: unknown };
  } & Partial<Parameters<typeof createSyncEngine>[0]>,
): EngineFixture => {
  const { respond, ...engineOptions } = options;
  const { api, calls } = makeApi(respond);
  const outbox = engineOptions.outbox ?? createOutbox();
  const backoff = makeBackoff();
  const engine = createSyncEngine({
    api,
    outbox,
    delay: backoff.delay,
    now: backoff.now,
    ...engineOptions,
  });
  return { calls, outbox, backoff, engine };
};

afterEach(async () => {
  await idbClear('outbox');
});

describe('sync engine · flush round trip', () => {
  it('flushes an enqueued create, reports it applied and empties the queue', async () => {
    const fixture = makeEngine({
      respond: (request) => ({ results: request.mutations.map(appliedResult) }),
    });

    await enqueueCreate(fixture.outbox);
    const result = expectFlushed(await fixture.engine.flush());

    expect(result).toMatchObject({ applied: 1, duplicate: 0 });
    expect(result.conflicts).toEqual([]);
    expect(result.rejected).toEqual([]);
    expect(await fixture.outbox.count()).toBe(0);
    // persisted: a fresh outbox reads the same emptied snapshot
    expect(await createOutbox().count()).toBe(0);
    expect(fixture.calls).toHaveLength(1);
    expect(fixture.calls[0]?.mutations[0]).toMatchObject({ tripId: TRIP_ID, type: 'trip.create' });
  });

  it('answers empty without touching the api when the queue is empty', async () => {
    const fixture = makeEngine({
      respond: () => ({ results: [] }),
    });

    const result: FlushResult = await fixture.engine.flush();

    expect(result).toEqual({ kind: 'empty' });
    expect(fixture.calls).toHaveLength(0);
  });

  it('sends at most the batch size and leaves the rest queued', async () => {
    const fixture = makeEngine({
      respond: (request) => ({ results: request.mutations.map(appliedResult) }),
      batchSize: 2,
    });
    await enqueueCreate(fixture.outbox, createUuidV7());
    await enqueueCreate(fixture.outbox, createUuidV7());
    await enqueueCreate(fixture.outbox, createUuidV7());

    const result = expectFlushed(await fixture.engine.flush());

    expect(result.applied).toBe(2);
    expect(fixture.calls[0]?.mutations).toHaveLength(2);
    expect(await fixture.outbox.count()).toBe(1);
  });
});

describe('sync engine · retries with backoff (TDD §5.3)', () => {
  it('reuses the idempotency key when a flush fails and is retried', async () => {
    const fixture = makeEngine({
      respond: (request) =>
        fixture.calls.length === 1
          ? offlineError()
          : { results: request.mutations.map(appliedResult) },
    });

    await enqueueCreate(fixture.outbox);
    const first = expectFailed(await fixture.engine.flush());
    expect(first.retryDelayMs).toBe(1000);
    expect(first.error).toBeInstanceOf(ApiNetworkError);
    // the queue keeps the mutation while offline
    expect(await fixture.outbox.count()).toBe(1);

    fixture.backoff.releaseNext();
    await settle();

    expect(fixture.calls).toHaveLength(2);
    const firstMutation = fixture.calls[0]?.mutations[0];
    const secondMutation = fixture.calls[1]?.mutations[0];
    // same UUIDv7 idempotency key and payload on the retry
    expect(secondMutation?.id).toBe(firstMutation?.id);
    expect(secondMutation?.payload).toEqual(firstMutation?.payload);
    expect(await fixture.outbox.count()).toBe(0);
  });

  it('backs off exponentially: 1000 → 2000 → 4000, capped at maxDelayMs', async () => {
    const fixture = makeEngine({
      respond: () => offlineError(),
      maxDelayMs: 5000,
    });

    await enqueueCreate(fixture.outbox);
    await fixture.engine.flush();
    expect(fixture.backoff.delays).toEqual([1000]);
    expect(fixture.calls).toHaveLength(1);

    fixture.backoff.releaseNext();
    await settle();
    expect(fixture.calls).toHaveLength(2);
    expect(fixture.backoff.delays).toEqual([1000, 2000]);

    fixture.backoff.releaseNext();
    await settle();
    expect(fixture.calls).toHaveLength(3);
    expect(fixture.backoff.delays).toEqual([1000, 2000, 4000]);

    fixture.backoff.releaseNext();
    await settle();
    expect(fixture.calls).toHaveLength(4);
    expect(fixture.backoff.delays).toEqual([1000, 2000, 4000, 5000]);
  });

  it('stop() cancels the scheduled retry', async () => {
    const fixture = makeEngine({
      respond: () => offlineError(),
    });

    await enqueueCreate(fixture.outbox);
    await fixture.engine.flush();
    fixture.engine.stop();
    fixture.backoff.releaseNext();
    await settle();

    expect(fixture.calls).toHaveLength(1);
    expect(await fixture.outbox.count()).toBe(1);
  });
});

describe('sync engine · offline and reconnect (TDD §5.3)', () => {
  it('queues while offline and flushes when the online event fires', async () => {
    let online = false;
    const fixture = makeEngine({
      respond: (request) => ({ results: request.mutations.map(appliedResult) }),
      isOnline: () => online,
      onlineTarget: window,
    });
    fixture.engine.start();

    await enqueueCreate(fixture.outbox);
    const offline = await fixture.engine.flush();
    expect(offline).toMatchObject({ kind: 'offline', retryDelayMs: 1000 });
    expect(fixture.calls).toHaveLength(0);
    expect(await fixture.outbox.count()).toBe(1);

    // push the record past its automatic retry window: only the online
    // reconnect (forced flush) may still send it.
    const queued = (await fixture.outbox.records())[0];
    if (queued === undefined) throw new Error('expected one queued record');
    await fixture.outbox.reschedule([
      { id: queued.id, attempts: 1, nextAttemptAt: Date.now() + 60_000 },
    ]);

    online = true;
    window.dispatchEvent(new Event('online'));
    await settle();

    expect(fixture.calls).toHaveLength(1);
    expect(await fixture.outbox.count()).toBe(0);
    fixture.engine.stop();
  });
});

describe('sync engine · per-op results (ADR-007)', () => {
  it('surfaces a version conflict and stops retrying the stale record', async () => {
    const fixture = makeEngine({
      respond: (request) => ({
        results: request.mutations.map((mutation) => ({
          id: mutation.id,
          tripId: mutation.tripId,
          type: mutation.type,
          status: 'conflict' as const,
          code: 'VERSION_CONFLICT',
          detail: 'trip version 1 is stale, current version is 7',
          currentVersion: 7,
        })),
      }),
    });

    await enqueueCreate(fixture.outbox);
    const result = expectFlushed(await fixture.engine.flush());

    expect(result.applied).toBe(0);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({
      tripId: TRIP_ID,
      status: 'conflict',
      code: 'VERSION_CONFLICT',
      currentVersion: 7,
    });
    // resolved by version: the stale record leaves the queue so it is not
    // retried blindly, but the conflict is surfaced to the caller.
    expect(await fixture.outbox.count()).toBe(0);
    expect(fixture.backoff.delays).toEqual([]);
  });

  it('treats a duplicate response as success and empties the queue', async () => {
    const fixture = makeEngine({
      respond: (request) => ({
        results: request.mutations.map((mutation) => ({
          id: mutation.id,
          tripId: mutation.tripId,
          type: mutation.type,
          status: 'duplicate' as const,
          version: 1,
        })),
      }),
    });

    await enqueueCreate(fixture.outbox);
    const result = expectFlushed(await fixture.engine.flush());

    expect(result).toMatchObject({ applied: 0, duplicate: 1 });
    expect(await fixture.outbox.count()).toBe(0);
  });

  it('surfaces rejected mutations without losing them', async () => {
    const fixture = makeEngine({
      respond: (request) => ({
        results: request.mutations.map((mutation) => ({
          id: mutation.id,
          tripId: mutation.tripId,
          type: mutation.type,
          status: 'rejected' as const,
          code: 'VALIDATION_ERROR',
          detail: 'kmStart: must be an integer',
        })),
      }),
    });

    await enqueueCreate(fixture.outbox);
    const result = expectFlushed(await fixture.engine.flush());

    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await fixture.outbox.count()).toBe(0);
  });
});

describe('sync engine · background retries', () => {
  it('surfaces conflicts found by an automatic retry to the background callback', async () => {
    let attempt = 0;
    const received: FlushSummary[] = [];
    const fixture = makeEngine({
      respond: (request) => {
        attempt += 1;
        const first = request.mutations[0];
        if (first === undefined) throw new Error('expected one mutation');
        if (attempt === 1) return offlineError();
        return {
          results: [
            {
              id: first.id,
              tripId: first.tripId,
              type: first.type,
              status: 'conflict' as const,
              code: 'VERSION_CONFLICT',
              currentVersion: 4,
            },
          ],
        };
      },
      onBackgroundFlush: (summary) => received.push(summary),
    });

    await enqueueCreate(fixture.outbox);
    await fixture.engine.flush();
    fixture.backoff.releaseNext();
    await settle();

    expect(fixture.calls).toHaveLength(2);
    expect(received).toHaveLength(1);
    expect(received[0]?.conflicts[0]?.currentVersion).toBe(4);
    expect(await fixture.outbox.count()).toBe(0);
    fixture.engine.stop();
  });
});

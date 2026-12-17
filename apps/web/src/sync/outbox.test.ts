/**
 * T-106 · outbox persistence tests (TDD §5.3): queued mutations survive in
 * the IndexedDB `outbox` store with their UUIDv7 idempotency key, and
 * corrupted storage degrades without losing the valid records.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { indexedDbAdapter, idbClear } from '../storage/indexeddb.js';
import {
  OUTBOX_SNAPSHOT_KEY,
  createOutbox,
  createOutboxPersistence,
  type OutboxPersistence,
  type OutboxRecord,
} from './outbox.js';
import { createUuidV7 } from './uuid7.js';

const TRIP_ID = createUuidV7();

const createPayload = () => ({
  truckId: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7c',
  tripDate: '2026-01-02',
  kmStart: 120,
});

const updatePayload = () => ({ version: 1, kmStart: 125 });
const closePayload = () => ({ kmEnd: 320 });

beforeEach(async () => {
  await idbClear('outbox');
});

describe('createOutbox · enqueue', () => {
  it('stores the mutation with a UUIDv7 idempotency key reused across retries', async () => {
    const outbox = createOutbox();

    const record = await outbox.enqueue({
      type: 'trip.create',
      tripId: TRIP_ID,
      payload: createPayload(),
    });

    expect(record.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(record.tripId).toBe(TRIP_ID);
    expect(record.type).toBe('trip.create');
    expect(record.attempts).toBe(0);
    expect(record.nextAttemptAt).toBe(0);
    expect(record.payload).toEqual(createPayload());
    expect(await outbox.records()).toEqual([record]);
  });

  it('persists into the IndexedDB outbox store across instances', async () => {
    const first = createOutbox();
    const record = await first.enqueue({
      type: 'trip.update',
      tripId: TRIP_ID,
      payload: updatePayload(),
    });

    const second = createOutbox();
    expect(await second.records()).toEqual([record]);
    expect(await second.count()).toBe(1);
  });

  it('accepts every sync mutation type of T-105', async () => {
    const outbox = createOutbox();
    const create = await outbox.enqueue({
      type: 'trip.create',
      tripId: TRIP_ID,
      payload: createPayload(),
    });
    await outbox.enqueue({ type: 'trip.update', tripId: TRIP_ID, payload: updatePayload() });
    await outbox.enqueue({ type: 'trip.close', tripId: TRIP_ID, payload: closePayload() });

    const records = await outbox.records();
    expect(records.map((r) => r.type)).toEqual(['trip.create', 'trip.update', 'trip.close']);
    expect(records[0]?.id).toBe(create.id);
    expect(records[1]?.payload).toEqual(updatePayload());
    expect(records[2]?.payload).toEqual(closePayload());
  });

  it('rejects a tripId that is not a UUIDv7', async () => {
    const outbox = createOutbox();

    await expect(
      outbox.enqueue({ type: 'trip.create', tripId: 'not-a-uuid', payload: createPayload() }),
    ).rejects.toThrow(/UUIDv7/);
    expect(await outbox.count()).toBe(0);
  });
});

describe('createOutbox · selection and cleanup', () => {
  it('due() returns only records whose next attempt time has arrived, in FIFO order', async () => {
    let tick = 0;
    const outbox = createOutbox({ now: () => tick++ });
    const first = await outbox.enqueue({
      type: 'trip.create',
      tripId: TRIP_ID,
      payload: createPayload(),
    });
    const second = await outbox.enqueue({
      type: 'trip.update',
      tripId: TRIP_ID,
      payload: updatePayload(),
    });
    await outbox.reschedule([
      { id: second.id, attempts: 2, nextAttemptAt: 10 },
      { id: first.id, attempts: 1, nextAttemptAt: 10 },
    ]);

    expect((await outbox.due(5)).map((r) => r.id)).toEqual([]);
    const due = await outbox.due(10);
    // FIFO: the original enqueue order survives the backoff update.
    expect(due.map((r) => r.id)).toEqual([first.id, second.id]);
    expect(due.map((r) => r.attempts)).toEqual([1, 2]);
  });

  it('remove() persists so a fresh instance no longer sees the record', async () => {
    const outbox = createOutbox();
    const record = await outbox.enqueue({
      type: 'trip.close',
      tripId: TRIP_ID,
      payload: closePayload(),
    });

    await outbox.remove(record.id);

    expect(await createOutbox().count()).toBe(0);
  });

  it('clear() empties the queue', async () => {
    const outbox = createOutbox();
    await outbox.enqueue({ type: 'trip.create', tripId: TRIP_ID, payload: createPayload() });

    await outbox.clear();

    expect(await outbox.count()).toBe(0);
    expect(await createOutbox().count()).toBe(0);
  });
});

describe('createOutbox · corruption boundary', () => {
  it('keeps valid records and drops only invalid ones read back from storage', async () => {
    const passthrough = indexedDbAdapter<unknown>({
      store: 'outbox',
      key: OUTBOX_SNAPSHOT_KEY,
      validate: (value) => value,
    });
    const good = {
      id: createUuidV7(),
      tripId: TRIP_ID,
      type: 'trip.create',
      payload: createPayload(),
      queuedAt: 1,
      attempts: 0,
      nextAttemptAt: 0,
    };
    await passthrough.save({
      records: [good, { nope: true }, null, { ...good, id: 'not-a-uuid', type: 'trip.delete' }],
    });

    const outbox = createOutbox();
    const records = await outbox.records();
    expect(records).toEqual([good]);
  });
});

describe('createOutboxPersistence', () => {
  it('round-trips through the persistence layer alone', async () => {
    const persistence = createOutboxPersistence();
    expect(await persistence.load()).toEqual([]);
    await persistence.save([
      {
        id: createUuidV7(),
        tripId: TRIP_ID,
        type: 'trip.update',
        payload: updatePayload(),
        queuedAt: 7,
        attempts: 3,
        nextAttemptAt: 70,
      },
    ]);
    expect((await persistence.load()).length).toBe(1);
  });
});

describe('createOutbox · cross-instance writes', () => {
  it('serializes snapshot updates from two instances through the shared lock', async () => {
    let stored: OutboxRecord[] = [];
    const persistence: OutboxPersistence = {
      load: async () => {
        const snapshot = stored;
        await new Promise<void>((resolve) => setTimeout(resolve, 1));
        return snapshot;
      },
      save: async (records) => {
        stored = [...records];
      },
    };
    let mutex: Promise<unknown> = Promise.resolve();
    const lock = async <T>(run: () => Promise<T>): Promise<T> => {
      const next = mutex.then(run, run);
      mutex = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    };
    const first = createOutbox({ persistence, lock });
    const second = createOutbox({ persistence, lock });

    await Promise.all([
      first.enqueue({ type: 'trip.create', tripId: TRIP_ID, payload: createPayload() }),
      second.enqueue({ type: 'trip.update', tripId: TRIP_ID, payload: updatePayload() }),
    ]);

    const records = await first.records();
    expect(records.map((record) => record.type).sort()).toEqual(['trip.create', 'trip.update']);
    expect(new Set(records.map((record) => record.id)).size).toBe(2);
  });
});

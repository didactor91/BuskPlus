/**
 * T-105 · `POST /api/v1/sync` (TDD §5.3 + ADR-007): idempotent batch of
 * outbox mutations, each carrying a UUIDv7 idempotency key; replaying the
 * same batch must not duplicate anything; conflicts resolved by `version`;
 * a closed trip cannot be modified — against a real PostgreSQL container
 * (TDD §10), reusing the auth test harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import {
  first,
  loginCookie,
  makeAuthApp,
  seedUser,
  startAuthHarness,
  stopAuthHarness,
  type AuthHarness,
  type InjectResult,
} from '../auth/testing';

import {
  linkUserClient,
  makeStop,
  makeTripPayload,
  seedClient,
  seedStore,
  seedTruck,
  setUserDefaultClient,
  uuidv7,
  type StopPayload,
  type TripPayload,
} from '../trips/test-helpers';

let h: AuthHarness;
let app: FastifyInstance;

let clientA: string;
let truckA: string;
let storeA1: string;
let storeA2: string;
let driverA: string;
let driverB: string;

let driverACookie: string;
let driverBCookie: string;
let adminCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  clientA = await seedClient(h.sql, 'Sync Client A');
  truckA = await seedTruck(h.sql, 'SYNC-01', 'Sync truck');
  storeA1 = await seedStore(h.sql, clientA, { shopCode: '01', name: 'Sync Store 1' });
  storeA2 = await seedStore(h.sql, clientA, { shopCode: '02', name: 'Sync Store 2' });

  driverA = await seedUser(h.sql, h.config, {
    email: 'sync-a@example.com',
    password: 'pw-a',
    role: 'driver',
    name: 'Sync A',
  });
  await linkUserClient(h.sql, driverA, clientA);
  await setUserDefaultClient(h.sql, driverA, clientA);

  driverB = await seedUser(h.sql, h.config, {
    email: 'sync-b@example.com',
    password: 'pw-b',
    role: 'driver',
    name: 'Sync B',
  });
  await linkUserClient(h.sql, driverB, clientA);
  await setUserDefaultClient(h.sql, driverB, clientA);

  await seedUser(h.sql, h.config, {
    email: 'sync-admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Sync Admin',
  });

  driverACookie = await loginCookie(app, 'sync-a@example.com', 'pw-a');
  driverBCookie = await loginCookie(app, 'sync-b@example.com', 'pw-b');
  adminCookie = await loginCookie(app, 'sync-admin@example.com', 'pw-admin');
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

// --- mutation helpers ---------------------------------------------------------

interface SyncMutation {
  readonly type: 'trip.create' | 'trip.update' | 'trip.close';
  readonly id: string;
  readonly tripId: string;
  readonly payload: object;
}

function createMutation(tripId: string, payload: TripPayload): SyncMutation {
  // The outbox serializes the full trip object; the sync contract carries the
  // key as `tripId`, so the redundant payload id is stripped here.
  const { id: _dropped, ...body } = payload;
  void _dropped;
  return { type: 'trip.create', id: uuidv7(), tripId, payload: body };
}

function updateMutation(
  tripId: string,
  version: number,
  payload: Record<string, unknown>,
): SyncMutation {
  return { type: 'trip.update', id: uuidv7(), tripId, payload: { ...payload, version } };
}

function closeMutation(tripId: string, kmEnd: number): SyncMutation {
  return { type: 'trip.close', id: uuidv7(), tripId, payload: { kmEnd } };
}

async function sync(cookie: string, mutations: readonly SyncMutation[]): Promise<InjectResult> {
  return app.inject({
    method: 'POST',
    url: '/api/v1/sync',
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload: { mutations },
  });
}

interface OpResult {
  readonly id: string;
  readonly tripId: string;
  readonly type: string;
  readonly status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  readonly code?: string;
  readonly version?: number;
  readonly currentVersion?: number;
}

function expectResults(response: InjectResult): readonly OpResult[] {
  expect(response.statusCode).toBe(200);
  const body: unknown = response.json();
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(`expected a JSON object, got: ${response.body.slice(0, 300)}`);
  }
  const results = (body as Record<string, unknown>)['results'];
  if (!Array.isArray(results)) {
    throw new Error(`expected results array, got: ${response.body.slice(0, 300)}`);
  }
  return results as readonly OpResult[];
}

/** One full outbox batch: create → update → close (returns the trip id). */
async function runFullBatch(
  cookie: string,
  extra: { readonly kmStart?: number } = {},
): Promise<string> {
  const trip = makeTripPayload(truckA, {
    kmStart: extra.kmStart ?? 10_000,
    stops: [makeStop(storeA1, { docks: { A: 3 } }), makeStop(storeA2, { note: 'nota outbox' })],
  });
  const response = await sync(cookie, [
    createMutation(trip.id, trip),
    updateMutation(trip.id, 1, { kmStart: (extra.kmStart ?? 10_000) + 20 }),
    closeMutation(trip.id, (extra.kmStart ?? 10_000) + 120),
  ]);
  const results = expectResults(response);
  expect(results.map((row) => row.status)).toEqual(['applied', 'applied', 'applied']);
  expect(results[1]?.version).toBe(2);
  expect(results[2]?.version).toBe(3);
  return trip.id;
}

describe('POST /api/v1/sync — protocol (TDD §5.3)', () => {
  it('requires a driver session (401 anonymous, 403 admin)', async () => {
    const anonymous = await sync('', [createMutation(uuidv7(), makeTripPayload(truckA))]);
    expect(anonymous.statusCode).toBe(401);

    const admin = await sync(adminCookie, []);
    expect(admin.statusCode).toBe(403);
    expect(admin.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('rejects a malformed batch: not a list, empty, or duplicate keys', async () => {
    const notList = await app.inject({
      method: 'POST',
      url: '/api/v1/sync',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': 'test-csrf',
        cookie: driverACookie,
      },
      payload: { mutations: 'nope' },
    });
    expect(notList.statusCode).toBe(400);
    expect(notList.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const empty = await sync(driverACookie, []);
    expect(empty.statusCode).toBe(400);

    const trip = makeTripPayload(truckA);
    const mutation = createMutation(trip.id, trip);
    const duplicateKeys = await sync(driverACookie, [mutation, mutation]);
    expect(duplicateKeys.statusCode).toBe(400);
    expect(duplicateKeys.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('applies a batch of outbox mutations in order and audits applied ops', async () => {
    const tripId = await runFullBatch(driverACookie);

    const rows = await h.sql<
      { status: string; km_start: number; km_end: number; version: number }[]
    >`SELECT status, km_start, km_end, version FROM trips WHERE id = ${tripId}`;
    expect(first(rows)).toMatchObject({
      status: 'closed',
      km_start: 10_020,
      km_end: 10_120,
      version: 3,
    });

    const audits = await h.sql<
      { action: string }[]
    >`SELECT action FROM audit_log WHERE entity = 'trip' AND entity_id = ${tripId} ORDER BY id`;
    expect(audits.map((row) => row.action)).toEqual([
      'trip.created',
      'trip.updated',
      'trip.closed',
    ]);
  });
});

describe('POST /api/v1/sync — idempotent replay (ADR-007)', () => {
  it('replaying the same batch duplicates nothing', async () => {
    const trip = makeTripPayload(truckA, {
      kmStart: 20_000,
      stops: [makeStop(storeA1, { docks: { A: 5 } }), makeStop(storeA2, { note: 'replay' })],
    });
    const batch = [
      createMutation(trip.id, trip),
      updateMutation(trip.id, 1, { kmStart: 20_050 }),
      closeMutation(trip.id, 20_300),
    ];

    const firstRun = await sync(driverACookie, batch);
    expect(firstRun.statusCode).toBe(200);

    const replay = await sync(driverACookie, batch);
    const results = expectResults(replay);
    expect(results.map((row) => row.status)).toEqual(['duplicate', 'duplicate', 'duplicate']);

    const trips = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM trips WHERE id = ${trip.id}`;
    expect(first(trips).n).toBe(1);
    const stops = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM trip_stops WHERE trip_id = ${trip.id}`;
    expect(first(stops).n).toBe(2);
    const audits = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM audit_log WHERE entity = 'trip' AND entity_id = ${trip.id}`;
    expect(first(audits).n).toBe(3); // only the first application audited

    const state = await h.sql<
      { version: number; km_start: number; km_end: number }[]
    >`SELECT version, km_start, km_end FROM trips WHERE id = ${trip.id}`;
    expect(first(state)).toEqual({ version: 3, km_start: 20_050, km_end: 20_300 });
  });

  it('replaying a plain create without changes is a duplicate', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 30_000, stops: [makeStop(storeA2)] });
    const batch = [createMutation(trip.id, trip)];

    const firstRun = await sync(driverACookie, batch);
    expect(expectResults(firstRun)[0]?.status).toBe('applied');

    const replay = await sync(driverACookie, batch);
    expect(expectResults(replay)[0]).toMatchObject({ status: 'duplicate', version: 1 });

    // different content for the same key is a conflict, not a duplicate
    const changed = await sync(driverACookie, [
      createMutation(trip.id, { ...trip, kmStart: 30_500 }),
    ]);
    expect(expectResults(changed)[0]).toMatchObject({ status: 'conflict', code: 'TRIP_EXISTS' });

    // leave the driver without an open trip for the later tests
    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 30_100)]));
    expect(cleanup[0]?.status).toBe('applied');
  });
});

describe('POST /api/v1/sync — conflict resolution by version (ADR-007)', () => {
  it('rejects a stale version with a per-op conflict and keeps the current state', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 40_000 });
    const results = expectResults(
      await sync(driverACookie, [
        createMutation(trip.id, trip),
        updateMutation(trip.id, 5, { kmStart: 40_999 }), // the trip is at version 1
      ]),
    );
    expect(results.map((row) => row.status)).toEqual(['applied', 'conflict']);
    expect(results[1]).toMatchObject({
      code: 'VERSION_CONFLICT',
      currentVersion: 1,
    });

    const state = await h.sql<
      { km_start: number; version: number }[]
    >`SELECT km_start, version FROM trips WHERE id = ${trip.id}`;
    expect(first(state)).toMatchObject({ km_start: 40_000, version: 1 });

    // leave the driver without an open trip for the later tests
    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 40_100)]));
    expect(cleanup.map((row) => row.status)).toEqual(['applied']);
  });

  it('refuses to modify a closed trip (update and conflicting close)', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 50_000 });
    const batch = [
      createMutation(trip.id, trip),
      closeMutation(trip.id, 50_100),
      updateMutation(trip.id, 2, { loadLabel: 'demasiado tarde' }),
      closeMutation(trip.id, 50_999), // different km_end on a closed trip → conflict
      closeMutation(trip.id, 50_100), // same km_end → duplicate replay
    ];

    const results = expectResults(await sync(driverACookie, batch));
    expect(results.map((row) => row.status)).toEqual([
      'applied',
      'applied',
      'conflict',
      'conflict',
      'duplicate',
    ]);
    expect(results[2]?.code).toBe('TRIP_CLOSED');
    expect(results[3]?.code).toBe('TRIP_CLOSED');
    // the replayed close with the SAME km_end is a duplicate, not a conflict
    expect(results[4]?.version).toBe(2);
  });

  it('reports a second open trip per driver as a per-op conflict without blocking the batch', async () => {
    const firstTrip = makeTripPayload(truckA, { kmStart: 60_000 });
    const secondTrip = makeTripPayload(truckA, { kmStart: 61_000 });

    const results = expectResults(
      await sync(driverACookie, [
        createMutation(firstTrip.id, firstTrip),
        createMutation(secondTrip.id, secondTrip),
        closeMutation(firstTrip.id, 60_500),
      ]),
    );
    expect(results.map((row) => row.status)).toEqual(['applied', 'conflict', 'applied']);
    expect(results[1]?.code).toBe('TRIP_OPEN_CONFLICT');
  });
});

describe('POST /api/v1/sync — authorization and validation per op', () => {
  it("rejects mutations on another driver's trip without touching it", async () => {
    const trip = makeTripPayload(truckA, { kmStart: 70_000 });
    await sync(driverACookie, [createMutation(trip.id, trip)]);

    const results = expectResults(
      await sync(driverBCookie, [
        createMutation(trip.id, trip),
        updateMutation(trip.id, 1, { kmStart: 70_100 }),
        closeMutation(trip.id, 70_200),
      ]),
    );
    // the create replay hits a foreign trip id: rejected without disclosure
    expect(results[0]).toMatchObject({ status: 'rejected', code: 'TRIP_ID_CONFLICT' });
    for (const result of results.slice(1)) {
      expect(result.status).toBe('rejected');
      expect(result.code).toBe('FORBIDDEN');
    }

    const state = await h.sql<
      { version: number; km_start: number; status: string }[]
    >`SELECT version, km_start, status FROM trips WHERE id = ${trip.id}`;
    expect(first(state)).toEqual({ version: 1, km_start: 70_000, status: 'open' });

    // leave the driver without an open trip for the later tests
    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 70_300)]));
    expect(cleanup[0]?.status).toBe('applied');
  });

  it('reports unknown trips as conflicts and validates payloads per op', async () => {
    const ghost = uuidv7();
    const results = expectResults(
      await sync(driverACookie, [
        updateMutation(ghost, 1, { kmStart: 1 }),
        closeMutation(ghost, 2),
      ]),
    );
    expect(results.map((row) => row.status)).toEqual(['conflict', 'conflict']);
    expect(results[0]?.code).toBe('TRIP_NOT_FOUND');

    const badPayload = await sync(driverACookie, [
      { type: 'trip.create', id: uuidv7(), tripId: uuidv7(), payload: { truckId: truckA } }, // missing fields
    ]);
    expect(badPayload.statusCode).toBe(400);
    expect(badPayload.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('validates stores of created stops against the driver client', async () => {
    const foreign = await seedStore(h.sql, await seedClient(h.sql, 'Sync Client B'), {
      shopCode: '99',
      name: 'Sync Foreign',
    });
    const trip = makeTripPayload(truckA, { kmStart: 80_000, stops: [makeStop(foreign)] });

    const results = expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]));
    expect(results[0]).toMatchObject({ status: 'conflict', code: 'VALIDATION_ERROR' });
  });

  it('uses stops payloads with ids, carts, done flags and docks verbatim', async () => {
    const trip = makeTripPayload(truckA, {
      kmStart: 90_000,
      stops: [
        makeStop(storeA1, { carts: 8, done: true, types: ['P', 'V'], docks: { C: 2, D: 9 } }),
      ],
    });
    const results = expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]));
    expect(results[0]?.status).toBe('applied');

    const stops = await h.sql<
      { carts: number; done: boolean; types: string[] }[]
    >`SELECT carts, done, types FROM trip_stops WHERE trip_id = ${trip.id}`;
    expect(first(stops)).toMatchObject({ carts: 8, done: true, types: ['P', 'V'] });
    const firstStopId = (trip.stops as readonly StopPayload[])[0]?.id;
    if (firstStopId === undefined) {
      throw new Error('expected the payload to carry a stop id');
    }
    const docks = await h.sql<
      { dock: string; carts: number }[]
    >`SELECT dock, carts FROM trip_stop_docks
      WHERE trip_stop_id = ${firstStopId}
      ORDER BY dock`;
    expect(docks).toEqual([
      { dock: 'C', carts: 2 },
      { dock: 'D', carts: 9 },
    ]);

    // leave the driver without an open trip for later tests
    const closed = expectResults(await sync(driverACookie, [closeMutation(trip.id, 90_100)]));
    expect(closed[0]?.status).toBe('applied');
  });
});

describe('POST /api/v1/sync — content-based replay fallback (ADR-007)', () => {
  it('duplicates a create replay with identical content even without the ledger row', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 51_000, stops: [makeStop(storeA1)] });

    const firstRun = expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]));
    expect(firstRun[0]?.status).toBe('applied');

    // Same content, a NEW mutation id (as if the batch had been applied via REST,
    // leaving no ledger row): the equal content still proves "already applied".
    const replay = expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]));
    expect(replay[0]).toMatchObject({ status: 'duplicate', version: 1 });

    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 51_100)]));
    expect(cleanup[0]?.status).toBe('applied');
  });

  it('conflicts when a replayed create carries a different clientId', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 52_000, stops: [makeStop(storeA1)] });

    const firstRun = expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]));
    expect(firstRun[0]?.status).toBe('applied');

    const foreign = expectResults(
      await sync(driverACookie, [
        createMutation(trip.id, { ...trip, clientId: crypto.randomUUID() }),
      ]),
    );
    expect(foreign[0]).toMatchObject({ status: 'conflict', code: 'TRIP_EXISTS' });

    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 52_100)]));
    expect(cleanup[0]?.status).toBe('applied');
  });

  it('duplicates an update replay whose version-1 content already matches the stored trip', async () => {
    const trip = makeTripPayload(truckA, { kmStart: 53_000 });
    expect(
      expectResults(await sync(driverACookie, [createMutation(trip.id, trip)]))[0]?.status,
    ).toBe('applied');

    const patch = { kmStart: 53_500 };
    const firstRun = expectResults(await sync(driverACookie, [updateMutation(trip.id, 1, patch)]));
    expect(firstRun[0]).toMatchObject({ status: 'applied', version: 2 });

    // Replay the same change with the pre-update version: the stored content
    // already equals the patch target, so this is a duplicate, not a conflict.
    const replay = expectResults(await sync(driverACookie, [updateMutation(trip.id, 1, patch)]));
    expect(replay[0]).toMatchObject({ status: 'duplicate', version: 2 });

    const cleanup = expectResults(await sync(driverACookie, [closeMutation(trip.id, 53_600)]));
    expect(cleanup[0]?.status).toBe('applied');
  });
});

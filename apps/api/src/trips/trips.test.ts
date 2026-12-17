/**
 * T-105 · trip routes (TDD §8: `POST /trips`, `PATCH /trips/:id`,
 * `POST /trips/:id/close`, `GET /trips?from&to&driver`; ADR-007 version
 * conflicts; §7 one open trip per driver, closed trips immutable, encrypted
 * `note`) — against a real PostgreSQL container (TDD §10), reusing the auth
 * test harness.
 *
 * Because §7 allows only ONE open trip per driver, every test closes the trip
 * it opens before finishing, so tests never depend on each other's state.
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
import { decryptField } from '../crypto';

import {
  linkUserClient,
  makeStop,
  makeTripPayload,
  seedClient,
  seedStore,
  seedTruck,
  setUserDefaultClient,
  uuidv7,
  type TripPayload,
} from './test-helpers';

let h: AuthHarness;
let app: FastifyInstance;

let clientA: string;
let clientB: string;
let truckA: string;
let truckB: string;
let storeA1: string;
let storeA2: string;
let storeB1: string;
let driverA: string;
let driverB: string;

let driverACookie: string;
let driverBCookie: string;
let adminCookie: string;
let employeeCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  clientA = await seedClient(h.sql, 'Trip Client A');
  clientB = await seedClient(h.sql, 'Trip Client B');
  truckA = await seedTruck(h.sql, '1234-GLM', 'Truck A');
  truckB = await seedTruck(h.sql, '5678-GLM', 'Truck B');
  storeA1 = await seedStore(h.sql, clientA, { shopCode: '09', name: 'Store A1' });
  storeA2 = await seedStore(h.sql, clientA, { shopCode: '44', name: 'Store A2' });
  storeB1 = await seedStore(h.sql, clientB, { shopCode: '77', name: 'Store B1' });

  driverA = await seedUser(h.sql, h.config, {
    email: 'driver-a@example.com',
    password: 'pw-a',
    role: 'driver',
    name: 'Driver A',
  });
  await linkUserClient(h.sql, driverA, clientA);
  await setUserDefaultClient(h.sql, driverA, clientA);

  driverB = await seedUser(h.sql, h.config, {
    email: 'driver-b@example.com',
    password: 'pw-b',
    role: 'driver',
    name: 'Driver B',
  });
  await linkUserClient(h.sql, driverB, clientB);
  await setUserDefaultClient(h.sql, driverB, clientB);

  await seedUser(h.sql, h.config, {
    email: 'admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Admin',
  });
  const employee = await seedUser(h.sql, h.config, {
    email: 'employee@example.com',
    password: 'pw-emp',
    role: 'employee',
    name: 'Employee',
  });
  await linkUserClient(h.sql, employee, clientA);

  driverACookie = await loginCookie(app, 'driver-a@example.com', 'pw-a');
  driverBCookie = await loginCookie(app, 'driver-b@example.com', 'pw-b');
  adminCookie = await loginCookie(app, 'admin@example.com', 'pw-admin');
  employeeCookie = await loginCookie(app, 'employee@example.com', 'pw-emp');
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

// --- call helpers (CSRF header on every mutating request) ---------------------

function post(url: string, cookie: string, payload: object): Promise<InjectResult> {
  return app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload,
  });
}

function patch(url: string, cookie: string, payload: object): Promise<InjectResult> {
  return app.inject({
    method: 'PATCH',
    url,
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload,
  });
}

function get(url: string, cookie: string): Promise<InjectResult> {
  return app.inject({ method: 'GET', url, headers: { cookie } });
}

function tripIdOf(response: InjectResult): string {
  const body: unknown = response.json();
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(`expected a trip object, got: ${response.body.slice(0, 300)}`);
  }
  const id = (body as Record<string, unknown>)['id'];
  if (typeof id !== 'string') {
    throw new Error(`trip object without id: ${response.body.slice(0, 300)}`);
  }
  return id;
}

function expectObject(response: InjectResult): Record<string, unknown> {
  const body: unknown = response.json();
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(`expected a JSON object, got: ${response.body.slice(0, 300)}`);
  }
  return body as Record<string, unknown>;
}

function expectArray(response: InjectResult): readonly Record<string, unknown>[] {
  const body: unknown = response.json();
  if (!Array.isArray(body)) {
    throw new Error(`expected a JSON array, got: ${response.body.slice(0, 300)}`);
  }
  return body;
}

/** Opens a trip for the driver and guarantees it is closed again afterwards. */
async function withOpenTrip(
  cookie: string,
  overrides: Partial<Omit<TripPayload, 'truckId'>>,
  run: (tripId: string) => Promise<void>,
): Promise<void> {
  const opened = await post(
    '/api/v1/trips',
    cookie,
    makeTripPayload(truckA, {
      stops: [
        makeStop(storeA1, { docks: { A: 6, D: 2 } }),
        makeStop(storeA2, { note: 'Dejar palés vacíos' }),
      ],
      ...overrides,
    }),
  );
  expect(opened.statusCode).toBe(201);
  const tripId = tripIdOf(opened);
  try {
    await run(tripId);
  } finally {
    await post(`/api/v1/trips/${tripId}/close`, cookie, { kmEnd: 999_999 });
  }
}

describe('POST /api/v1/trips (TDD §8)', () => {
  it('requires a session', async () => {
    const response = await post('/api/v1/trips', '', makeTripPayload(truckA));
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('rejects non-driver roles with 403', async () => {
    const admin = await post('/api/v1/trips', adminCookie, makeTripPayload(truckA));
    expect(admin.statusCode).toBe(403);
    expect(admin.json()).toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const employee = await post('/api/v1/trips', employeeCookie, makeTripPayload(truckA));
    expect(employee.statusCode).toBe(403);
  });

  it('opens a trip with stops and docks, resolving the driver client, and audits it', async () => {
    const payload = makeTripPayload(truckA, {
      stops: [
        makeStop(storeA1, { docks: { A: 6, D: 2 } }),
        makeStop(storeA2, { note: 'Dejar palés vacíos', types: ['C'] }),
      ],
    });

    const response = await post('/api/v1/trips', driverACookie, payload);
    expect(response.statusCode).toBe(201);
    const tripId = tripIdOf(response);

    try {
      const body = expectObject(response);
      expect(body).toMatchObject({
        id: payload.id,
        clientId: clientA,
        driverId: driverA,
        truckId: truckA,
        tripDate: '2026-03-10',
        shift: 'M',
        kind: 'ruta',
        loadLabel: 'Ruta 12',
        status: 'open',
        kmStart: 120_000,
        kmEnd: null,
        closedAt: null,
        version: 1,
      });
      expect(typeof body['openedAt']).toBe('string');

      const stops = body['stops'] as readonly Record<string, unknown>[];
      expect(stops).toHaveLength(2);
      expect(stops[0]).toMatchObject({
        id: (payload.stops ?? [])[0]?.id,
        position: 0,
        storeId: storeA1,
        types: ['S', 'V'],
        carts: 3,
        done: false,
        note: null,
        docks: { A: 6, D: 2 },
      });
      expect(stops[1]).toMatchObject({
        position: 1,
        storeId: storeA2,
        types: ['C'],
        note: 'Dejar palés vacíos',
      });

      const audits = await h.sql<
        { action: string }[]
      >`SELECT action FROM audit_log WHERE entity = 'trip' AND entity_id = ${tripId}`;
      expect(audits.map((row) => row.action)).toEqual(['trip.created']);
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 120_400 });
    }
  });

  it('encrypts the stop note at rest (no plaintext, decryptable with the row AAD)', async () => {
    const note = 'Cliente pide entrada por el muelle B';
    const payload = makeTripPayload(truckA, { stops: [makeStop(storeA1, { note })] });

    const response = await post('/api/v1/trips', driverACookie, payload);
    expect(response.statusCode).toBe(201);
    const tripId = tripIdOf(response);

    try {
      const rows = await h.sql<
        { id: string; note_enc: Buffer | null }[]
      >`SELECT id, note_enc FROM trip_stops WHERE trip_id = ${tripId}`;
      const row = first(rows);
      expect(row.note_enc).not.toBeNull();
      const stored = row.note_enc ?? Buffer.alloc(0);
      expect(stored.toString('utf8')).not.toContain(note);

      const decrypted = decryptField(
        { table: 'trip_stops', column: 'note_enc', id: row.id },
        stored,
        h.config.appEncKeys,
      ).toString('utf8');
      expect(decrypted).toBe(note);
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 120_500 });
    }
  });

  it('replays the same create idempotently (no duplicates, no second audit row)', async () => {
    const payload = makeTripPayload(truckA, { stops: [makeStop(storeA1)] });

    const firstCreate = await post('/api/v1/trips', driverACookie, payload);
    expect(firstCreate.statusCode).toBe(201);
    const tripId = tripIdOf(firstCreate);

    try {
      const replay = await post('/api/v1/trips', driverACookie, payload);
      expect(replay.statusCode).toBe(200);
      expect(tripIdOf(replay)).toBe(tripId);

      const trips = await h.sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM trips WHERE id = ${tripId}`;
      expect(first(trips).n).toBe(1);
      const stops = await h.sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM trip_stops WHERE trip_id = ${tripId}`;
      expect(first(stops).n).toBe(1);
      const audits = await h.sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM audit_log WHERE entity = 'trip' AND entity_id = ${tripId}`;
      expect(first(audits).n).toBe(1);
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 120_600 });
    }
  });

  it('rejects a second open trip for the driver with a clean conflict, but allows one after closing', async () => {
    const firstTrip = await post('/api/v1/trips', driverBCookie, makeTripPayload(truckB));
    expect(firstTrip.statusCode).toBe(201);
    const firstId = tripIdOf(firstTrip);

    const second = await post('/api/v1/trips', driverBCookie, makeTripPayload(truckB));
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ status: 409, code: 'TRIP_OPEN_CONFLICT' });

    await post(`/api/v1/trips/${firstId}/close`, driverBCookie, { kmEnd: 120_700 });

    const third = await post('/api/v1/trips', driverBCookie, makeTripPayload(truckB));
    expect(third.statusCode).toBe(201);
    await post(`/api/v1/trips/${tripIdOf(third)}/close`, driverBCookie, { kmEnd: 120_800 });
  });

  it('rejects a trip id already used by another driver without disclosure', async () => {
    await withOpenTrip(driverACookie, {}, async (tripId) => {
      const stolen = await post('/api/v1/trips', driverBCookie, {
        ...makeTripPayload(truckA),
        id: tripId,
        truckId: truckB,
      });
      expect(stolen.statusCode).toBe(403);
      expect(stolen.json()).toMatchObject({ code: 'TRIP_ID_CONFLICT' });
      expect(stolen.body).not.toContain(driverA);
    });
  });

  it('validates the payload: missing kmStart, unknown truck, foreign store, bad uuid', async () => {
    const withoutKm = await post('/api/v1/trips', driverACookie, {
      id: uuidv7(),
      truckId: truckA,
      tripDate: '2026-03-10',
      loadLabel: null,
    });
    expect(withoutKm.statusCode).toBe(400);
    expect(withoutKm.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const unknownTruck = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(crypto.randomUUID()),
    );
    expect(unknownTruck.statusCode).toBe(400);

    const foreignStore = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, {
        stops: [makeStop(storeB1)],
      }),
    );
    expect(foreignStore.statusCode).toBe(400);
    expect(foreignStore.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const badUuid = await post('/api/v1/trips', driverACookie, {
      ...makeTripPayload(truckA),
      id: 'not-a-uuid-v7',
    });
    expect(badUuid.statusCode).toBe(400);
    expect(badUuid.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const duplicateType = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, {
        stops: [makeStop(storeA1, { types: ['S', 'S'] })],
      }),
    );
    expect(duplicateType.statusCode).toBe(400);
    expect(duplicateType.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(String((duplicateType.json() as Record<string, unknown>)['detail'])).toContain(
      'duplicate load type',
    );
  });

  it('rejects an explicit clientId the driver does not belong to', async () => {
    const response = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, { clientId: clientB }),
    );
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('resolves the client from user_clients when no default is set', async () => {
    const driverC = await seedUser(h.sql, h.config, {
      email: 'driver-c@example.com',
      password: 'pw-c',
      role: 'driver',
      name: 'Driver C',
    });
    await linkUserClient(h.sql, driverC, clientA);
    const driverCCookie = await loginCookie(app, 'driver-c@example.com', 'pw-c');

    const opened = await post('/api/v1/trips', driverCCookie, makeTripPayload(truckA));
    expect(opened.statusCode).toBe(201);
    expect(expectObject(opened)['clientId']).toBe(clientA);
    await post(`/api/v1/trips/${tripIdOf(opened)}/close`, driverCCookie, { kmEnd: 120_900 });
  });
});

describe('PATCH /api/v1/trips/:id (TDD §8, ADR-007)', () => {
  it('404 for unknown and malformed ids', async () => {
    const unknown = await patch(`/api/v1/trips/${uuidv7()}`, driverACookie, { version: 1 });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'NOT_FOUND' });

    const malformed = await patch('/api/v1/trips/not-a-uuid', driverACookie, { version: 1 });
    expect(malformed.statusCode).toBe(404);
  });

  it('denies other drivers and non-driver roles (ownership + role)', async () => {
    await withOpenTrip(driverACookie, {}, async (tripId) => {
      const stranger = await patch(`/api/v1/trips/${tripId}`, driverBCookie, {
        version: 1,
        loadLabel: 'robado',
      });
      expect(stranger.statusCode).toBe(403);
      expect(stranger.json()).toMatchObject({ code: 'FORBIDDEN' });

      const admin = await patch(`/api/v1/trips/${tripId}`, adminCookie, {
        version: 1,
        loadLabel: 'admin',
      });
      expect(admin.statusCode).toBe(403);
    });
  });

  it('updates an open trip for its owner, bumping the version', async () => {
    await withOpenTrip(driverACookie, { kmStart: 100 }, async (tripId) => {
      const response = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
        version: 1,
        kmStart: 150,
        loadLabel: 'Ruta 12 (ampliada)',
        shift: 'T',
      });

      expect(response.statusCode).toBe(200);
      expect(expectObject(response)).toMatchObject({
        id: tripId,
        kmStart: 150,
        loadLabel: 'Ruta 12 (ampliada)',
        shift: 'T',
        version: 2,
        status: 'open',
      });

      const audits = await h.sql<
        { action: string }[]
      >`SELECT action FROM audit_log WHERE entity = 'trip' AND entity_id = ${tripId}`;
      expect(audits.map((row) => row.action)).toEqual(['trip.created', 'trip.updated']);
    });
  });

  it('answers 409 VERSION_CONFLICT on a stale version and leaves the trip unchanged', async () => {
    await withOpenTrip(driverACookie, { kmStart: 200 }, async (tripId) => {
      // bring the trip to version 2 first
      const bump = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
        version: 1,
        kmStart: 250,
      });
      expect(bump.statusCode).toBe(200);

      const stale = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
        version: 1,
        kmStart: 999,
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });

      const rows = await h.sql<
        { km_start: number; version: number }[]
      >`SELECT km_start, version FROM trips WHERE id = ${tripId}`;
      expect(first(rows)).toEqual({ km_start: 250, version: 2 });
    });
  });

  it('requires the version field for optimistic concurrency', async () => {
    await withOpenTrip(driverACookie, {}, async (tripId) => {
      const response = await patch(`/api/v1/trips/${tripId}`, driverACookie, { kmStart: 5 });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });

  it('replaces the stop list when stops are provided', async () => {
    await withOpenTrip(driverACookie, { kmStart: 300 }, async (tripId) => {
      const newStops = [makeStop(storeA2, { types: ['P'], docks: { C: 4 } })];
      const response = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
        version: 1,
        stops: newStops,
      });

      expect(response.statusCode).toBe(200);
      const stops = expectObject(response)['stops'] as readonly Record<string, unknown>[];
      expect(stops).toHaveLength(1);
      expect(stops[0]).toMatchObject({ id: newStops[0]?.id, storeId: storeA2, docks: { C: 4 } });

      const rows = await h.sql<
        { n: number }[]
      >`SELECT count(*)::int AS n FROM trip_stops WHERE trip_id = ${tripId}`;
      expect(first(rows).n).toBe(1);
    });
  });

  it('rejects patching a closed trip (immutable, ADR-007)', async () => {
    const opened = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, { kmStart: 400 }),
    );
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);

    const closed = await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 450 });
    expect(closed.statusCode).toBe(200);

    const response = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
      version: 2,
      kmStart: 401,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ status: 409, code: 'TRIP_CLOSED' });
  });
});

describe('POST /api/v1/trips/:id/close (TDD §8)', () => {
  it('closes with km_end for the owner, stamping closed_at and auditing', async () => {
    await withOpenTrip(driverACookie, { kmStart: 500 }, async (tripId) => {
      const response = await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 560 });

      expect(response.statusCode).toBe(200);
      const body = expectObject(response);
      expect(body).toMatchObject({
        id: tripId,
        status: 'closed',
        kmStart: 500,
        kmEnd: 560,
        version: 2,
      });
      expect(typeof body['closedAt']).toBe('string');

      const audits = await h.sql<
        { action: string }[]
      >`SELECT action FROM audit_log WHERE entity = 'trip' AND entity_id = ${tripId}`;
      expect(audits.map((row) => row.action)).toEqual(['trip.created', 'trip.closed']);
    });
  });

  it('rejects km_end below km_start and leaves the trip open', async () => {
    await withOpenTrip(driverACookie, { kmStart: 600 }, async (tripId) => {
      const response = await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 599 });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      const rows = await h.sql<{ status: string }[]>`SELECT status FROM trips WHERE id = ${tripId}`;
      expect(first(rows).status).toBe('open');
    });
  });

  it('rejects closing twice and denies other drivers', async () => {
    const opened = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, { kmStart: 700 }),
    );
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);

    const firstClose = await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 720 });
    expect(firstClose.statusCode).toBe(200);

    const again = await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 721 });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'TRIP_CLOSED' });

    const stranger = await post(`/api/v1/trips/${tripId}/close`, driverBCookie, { kmEnd: 722 });
    expect(stranger.statusCode).toBe(403);

    const anonymous = await post(`/api/v1/trips/${tripId}/close`, '', { kmEnd: 723 });
    expect(anonymous.statusCode).toBe(401);
  });

  it('404 for an unknown trip', async () => {
    const response = await post(`/api/v1/trips/${uuidv7()}/close`, driverACookie, { kmEnd: 100 });
    expect(response.statusCode).toBe(404);
  });
});

describe('GET /api/v1/trips?from&to&driver (TDD §8)', () => {
  it('requires a session', async () => {
    const response = await get('/api/v1/trips', '');
    expect(response.statusCode).toBe(401);
  });

  it('shows a driver only their own trips, with decrypted notes', async () => {
    const payload = makeTripPayload(truckA, {
      tripDate: '2026-05-01',
      stops: [makeStop(storeA1, { note: 'Aviso del muelle' })],
    });
    const opened = await post('/api/v1/trips', driverACookie, payload);
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);

    try {
      const own = await get('/api/v1/trips', driverACookie);
      expect(own.statusCode).toBe(200);
      const trip = expectArray(own).find((row) => row['id'] === tripId);
      expect(trip).toBeDefined();
      const stops = (trip ?? {})['stops'] as readonly Record<string, unknown>[] | undefined;
      expect(stops?.[0]).toMatchObject({ note: 'Aviso del muelle' });

      const other = await get('/api/v1/trips', driverBCookie);
      expect(expectArray(other).find((row) => row['id'] === tripId)).toBeUndefined();
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 121_000 });
    }
  });

  it('rejects a driver asking for another driver id', async () => {
    const response = await get(`/api/v1/trips?driver=${driverB}`, driverACookie);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('filters by inclusive date range', async () => {
    const payload = makeTripPayload(truckA, { tripDate: '2026-06-02' });
    const opened = await post('/api/v1/trips', driverACookie, payload);
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);

    try {
      const inside = await get('/api/v1/trips?from=2026-06-01&to=2026-06-02', driverACookie);
      expect(expectArray(inside).find((row) => row['id'] === tripId)).toBeDefined();

      const beforeOnly = await get('/api/v1/trips?to=2026-06-01', driverACookie);
      expect(expectArray(beforeOnly).find((row) => row['id'] === tripId)).toBeUndefined();

      const afterOnly = await get('/api/v1/trips?from=2026-06-03', driverACookie);
      expect(expectArray(afterOnly).find((row) => row['id'] === tripId)).toBeUndefined();
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 121_100 });
    }
  });

  it('lets admin query all trips and filter by driver', async () => {
    const all = await get('/api/v1/trips', adminCookie);
    expect(all.statusCode).toBe(200);
    const trips = expectArray(all);
    expect(trips.length).toBeGreaterThanOrEqual(1);
    expect(new Set(trips.map((row) => row['driverId'])).has(driverB)).toBe(true);

    const filtered = await get(`/api/v1/trips?driver=${driverB}`, adminCookie);
    const filteredTrips = expectArray(filtered);
    expect(filteredTrips.length).toBeGreaterThanOrEqual(1);
    for (const row of filteredTrips) {
      expect(row['driverId']).toBe(driverB);
    }

    const nobody = await get(`/api/v1/trips?driver=${uuidv7()}`, adminCookie);
    expect(expectArray(nobody)).toHaveLength(0);

    const badRange = await get('/api/v1/trips?from=yesterday', adminCookie);
    expect(badRange.statusCode).toBe(400);
  });

  it('rejects a malformed driver filter and a malformed to date with 400', async () => {
    const badDriver = await get('/api/v1/trips?driver=not-a-uuid', adminCookie);
    expect(badDriver.statusCode).toBe(400);
    expect(badDriver.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const badTo = await get('/api/v1/trips?to=not-a-date', adminCookie);
    expect(badTo.statusCode).toBe(400);
    expect(badTo.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('clears shift and loadLabel with an explicit null in the patch', async () => {
    const opened = await post(
      '/api/v1/trips',
      driverACookie,
      makeTripPayload(truckA, {
        shift: 'M',
        loadLabel: 'Ruta 12',
      }),
    );
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);

    try {
      const cleared = await patch(`/api/v1/trips/${tripId}`, driverACookie, {
        version: 1,
        shift: null,
        loadLabel: null,
      });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json()).toMatchObject({ shift: null, loadLabel: null, version: 2 });
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 121_200 });
    }
  });

  it('lists a stopless trip with an empty stops array', async () => {
    const opened = await post('/api/v1/trips', driverACookie, makeTripPayload(truckA)); // default stops: []
    expect(opened.statusCode).toBe(201);
    const tripId = tripIdOf(opened);
    expect((opened.json() as Record<string, unknown>)['stops']).toEqual([]);

    try {
      const listed = expectArray(await get('/api/v1/trips', driverACookie));
      const trip = listed.find((row) => row['id'] === tripId);
      expect(trip).toBeDefined();
      expect((trip ?? {})['stops']).toEqual([]);
    } finally {
      await post(`/api/v1/trips/${tripId}/close`, driverACookie, { kmEnd: 121_300 });
    }
  });
});

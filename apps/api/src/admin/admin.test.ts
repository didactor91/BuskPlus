/**
 * T-200 · admin CRUD routes (TDD §8) against a real PostgreSQL container
 * (TDD §10, auth test harness): clients, trucks, stores and facilities.
 *
 * - Admin-only role checks (driver/employee/anonymous denied).
 * - CRUD round-trips (create → conflict → patch → delete).
 * - Every write leaves an `audit_log` row, stored as proper `jsonb`.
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

let h: AuthHarness;
let app: FastifyInstance;

let adminCookie: string;
let driverCookie: string;
let employeeCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  await seedUser(h.sql, h.config, { email: 'admin@example.com', password: 'pw-admin', role: 'admin', name: 'Admin' });
  await seedUser(h.sql, h.config, { email: 'driver@example.com', password: 'pw-driver', role: 'driver', name: 'Driver' });
  await seedUser(h.sql, h.config, { email: 'employee@example.com', password: 'pw-emp', role: 'employee', name: 'Employee' });

  adminCookie = await loginCookie(app, 'admin@example.com', 'pw-admin');
  driverCookie = await loginCookie(app, 'driver@example.com', 'pw-driver');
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

function del(url: string, cookie: string): Promise<InjectResult> {
  return app.inject({ method: 'DELETE', url, headers: { 'x-csrf-token': 'test-csrf', cookie } });
}

function get(url: string, cookie: string): Promise<InjectResult> {
  return app.inject({ method: 'GET', url, headers: { cookie } });
}

/** Creates a client through the API and returns its id. */
async function createClient(name: string): Promise<string> {
  const response = await post('/api/v1/clients', adminCookie, { name });
  expect(response.statusCode).toBe(201);
  const body = response.json() as { id: string };
  return body.id;
}

interface AuditRow {
  readonly id: string;
  readonly action: string;
  readonly entity: string;
  readonly entity_id: string | null;
  readonly actor_id: string | null;
  readonly diff: unknown;
}

async function auditsOf(entity: string, entityId: string): Promise<readonly AuditRow[]> {
  return h.sql<AuditRow[]>`SELECT id, action, entity, entity_id, actor_id, diff
    FROM audit_log WHERE entity = ${entity} AND entity_id = ${entityId} ORDER BY id`;
}

// --- role permissions (TDD §8: admin only) ------------------------------------

describe('admin route role checks', () => {
  it('rejects anonymous callers with 401', async () => {
    const response = await post('/api/v1/clients', '', { name: 'No Session' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('rejects drivers and employees with 403 on every admin collection', async () => {
    const cases: readonly (readonly [string, object])[] = [
      ['/api/v1/clients', { name: 'X' }],
      ['/api/v1/trucks', { plate: '9999-XXX' }],
      ['/api/v1/users', { role: 'driver', name: 'X', email: 'x@example.com', password: 'password-1' }],
      ['/api/v1/stores', { clientId: crypto.randomUUID(), shopCode: '1', name: 'X' }],
      ['/api/v1/facilities', { clientId: crypto.randomUUID(), name: 'X', entry: 0, docks: {} }],
    ];
    for (const [url, payload] of cases) {
      for (const cookie of [driverCookie, employeeCookie]) {
        const response = await post(url, cookie, payload);
        expect(response.statusCode, `${url}`).toBe(403);
        expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
      }
    }
  });

  it('rejects mutating admin requests without the CSRF header', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      payload: { name: 'No CSRF' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'CSRF_FAILED' });
  });

  it('accepts GET /stores for a driver (T-103 catalog route still reachable)', async () => {
    const response = await get('/api/v1/stores', driverCookie);
    expect(response.statusCode).toBe(200);
  });
});

// --- clients -------------------------------------------------------------------

describe('POST/PATCH/DELETE /clients (admin)', () => {
  it('creates, rejects duplicates, patches and deletes; audits each write', async () => {
    const clientId = await createClient('Client Alpha');
    expect(typeof clientId).toBe('string');

    const duplicate = await post('/api/v1/clients', adminCookie, { name: 'Client Alpha' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'CLIENT_EXISTS' });

    const renamed = await patch(`/api/v1/clients/${clientId}`, adminCookie, { name: 'Client Alpha 2' });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: 'Client Alpha 2' });

    const deleted = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(deleted.statusCode).toBe(204);
    const gone = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(gone.statusCode).toBe(404);

    const audits = await auditsOf('client', clientId);
    expect(audits.map((row) => row.action)).toEqual(['client.created', 'client.updated', 'client.deleted']);
    expect(audits[0]?.actor_id).not.toBeNull();
  });

  it('validates the payload with 400 VALIDATION_ERROR', async () => {
    const response = await post('/api/v1/clients', adminCookie, { name: '' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects deleting a client still referenced by a store with 409', async () => {
    const clientId = await createClient('Client Referenced');
    const store = await post('/api/v1/stores', adminCookie, { clientId, shopCode: '01', name: 'Anchor Store' });
    expect(store.statusCode).toBe(201);

    const deleted = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json()).toMatchObject({ code: 'CLIENT_IN_USE' });
  });
});

// --- trucks --------------------------------------------------------------------

describe('POST/PATCH/DELETE /trucks (admin)', () => {
  it('creates, rejects duplicate plates, patches and deletes; audits each write', async () => {
    const created = await post('/api/v1/trucks', adminCookie, { plate: '0001-TST', alias: 'Truck One' });
    expect(created.statusCode).toBe(201);
    const truck = created.json() as { id: string; plate: string; alias: string | null; active: boolean };
    expect(truck).toMatchObject({ plate: '0001-TST', alias: 'Truck One', active: true });

    const duplicate = await post('/api/v1/trucks', adminCookie, { plate: '0001-TST' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'TRUCK_EXISTS' });

    const patched = await patch(`/api/v1/trucks/${truck.id}`, adminCookie, { alias: 'Renamed', active: false });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ alias: 'Renamed', active: false });

    expect((await del(`/api/v1/trucks/${truck.id}`, adminCookie)).statusCode).toBe(204);

    const audits = await auditsOf('truck', truck.id);
    expect(audits.map((row) => row.action)).toEqual(['truck.created', 'truck.updated', 'truck.deleted']);
  });
});

// --- stores --------------------------------------------------------------------

describe('POST/PATCH/DELETE /stores (admin)', () => {
  it('creates a full store, patches it and deletes it; audits each write', async () => {
    const clientId = await createClient('Store Client');

    const created = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '44',
      name: 'Store Plusfresc',
      address: 'Carrer Major 1',
      city: 'Girona',
      lat: 41.9794,
      lng: 2.8214,
      phone: '972000000',
      opening: 'L-D 9:00-21:00',
      hasWifi: true,
      active: true,
    });
    expect(created.statusCode).toBe(201);
    const store = created.json() as Record<string, unknown>;
    expect(store).toMatchObject({
      clientId,
      shopCode: '44',
      name: 'Store Plusfresc',
      address: 'Carrer Major 1',
      city: 'Girona',
      lat: 41.9794,
      lng: 2.8214,
      hasWifi: true,
      active: true,
    });
    const storeId = store['id'] as string;

    const duplicate = await post('/api/v1/stores', adminCookie, { clientId, shopCode: '44', name: 'Another' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'STORE_EXISTS' });

    const patched = await patch(`/api/v1/stores/${storeId}`, adminCookie, { name: 'Store Renamed', hasWifi: false });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ name: 'Store Renamed', hasWifi: false, shopCode: '44' });

    expect((await del(`/api/v1/stores/${storeId}`, adminCookie)).statusCode).toBe(204);

    const audits = await auditsOf('store', storeId);
    expect(audits.map((row) => row.action)).toEqual(['store.created', 'store.updated', 'store.deleted']);
  });

  it('requires an existing client and valid coordinates', async () => {
    const missing = await post('/api/v1/stores', adminCookie, {
      clientId: crypto.randomUUID(),
      shopCode: '9',
      name: 'Orphan',
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const badLat = await post('/api/v1/stores', adminCookie, {
      clientId: crypto.randomUUID(),
      shopCode: '9',
      name: 'Bad',
      lat: 200,
    });
    expect(badLat.statusCode).toBe(400);
  });
});

// --- facilities with docks -------------------------------------------------------

const ALL_DOCKS: Record<string, number> = { A: 0, B: 4, C: 8, D: 12, E: 16, F: 20, G: 24 };

function facilityPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: 'Supsa', entry: 2, docks: ALL_DOCKS, ...overrides };
}

describe('POST/PATCH/DELETE /facilities (admin, with docks)', () => {
  it('creates a facility with its docks, patches it and deletes it; audits each write', async () => {
    const clientId = await createClient('Facility Client');

    const created = await post(
      '/api/v1/facilities',
      adminCookie,
      facilityPayload({ clientId, name: 'Supsa Centre' }),
    );
    expect(created.statusCode).toBe(201);
    const facility = created.json() as Record<string, unknown>;
    expect(facility['name']).toBe('Supsa Centre');
    expect(facility['entry']).toBe(2);
    expect(facility['docks']).toEqual(ALL_DOCKS);
    const facilityId = facility['id'] as string;

    const duplicate = await post('/api/v1/facilities', adminCookie, facilityPayload({ clientId, id: facilityId }));
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'FACILITY_EXISTS' });

    const patched = await patch(`/api/v1/facilities/${facilityId}`, adminCookie, {
      name: 'Supsa Nord',
      entry: 3,
      docks: { ...ALL_DOCKS, A: 1 },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ name: 'Supsa Nord', entry: 3 });
    expect((patched.json() as Record<string, unknown>)['docks']).toEqual({ ...ALL_DOCKS, A: 1 });

    expect((await del(`/api/v1/facilities/${facilityId}`, adminCookie)).statusCode).toBe(204);

    const audits = await auditsOf('facility', facilityId);
    expect(audits.map((row) => row.action)).toEqual(['facility.created', 'facility.updated', 'facility.deleted']);
  });

  it('rejects an incomplete dock set and an unknown client', async () => {
    const incomplete = await post('/api/v1/facilities', adminCookie, {
      clientId: crypto.randomUUID(),
      name: 'Supsa',
      entry: 0,
      docks: { A: 0, B: 4 },
    });
    expect(incomplete.statusCode).toBe(400);
    expect(incomplete.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const unknownClient = await post('/api/v1/facilities', adminCookie, {
      clientId: crypto.randomUUID(),
      ...facilityPayload(),
    });
    expect(unknownClient.statusCode).toBe(400);
    expect(unknownClient.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

// --- audit diff jsonb (writeAudit quirk fixed) ------------------------------------

// --- T-210 · admin GET list endpoints (/api/v1/admin/*, admin only) ---------------

interface PagedBody {
  readonly items: readonly Record<string, unknown>[];
  readonly total: number;
}

async function listBody(url: string): Promise<PagedBody> {
  const response = await get(url, adminCookie);
  expect(response.statusCode, url).toBe(200);
  return response.json() as PagedBody;
}

describe('GET /api/v1/admin/* (list endpoints, T-210)', () => {
  it('lists clients with the paged shape, text filter and pagination', async () => {
    await createClient('List Client Uno');
    await createClient('List Client Dos');

    const body = await listBody('/api/v1/admin/clients?q=List%20Client&limit=1&offset=0');
    expect(body.items.length).toBe(1);
    expect(body.total).toBeGreaterThanOrEqual(2);
    expect(body.items[0]).toMatchObject({ name: expect.stringContaining('List Client') });
    expect(Object.keys(body.items[0] ?? {}).sort()).toEqual(['createdAt', 'id', 'name']);

    const second = await listBody('/api/v1/admin/clients?q=List%20Client&limit=1&offset=1');
    expect(second.items[0]).toMatchObject({ name: expect.stringContaining('List Client') });
    expect(second.items[0]).not.toMatchObject(body.items[0] ?? {});
  });

  it('lists trucks with the truck DTO shape', async () => {
    const created = await post('/api/v1/trucks', adminCookie, { plate: '2100-LST', alias: 'List Truck' });
    expect(created.statusCode).toBe(201);

    const body = await listBody('/api/v1/admin/trucks?q=2100-LST');
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.items[0]).toMatchObject({ plate: '2100-LST', alias: 'List Truck', active: true });
    expect(Object.keys(body.items[0] ?? {}).sort()).toEqual(['active', 'alias', 'id', 'plate']);
  });

  it('lists stores and facilities with the paged shape', async () => {
    const clientId = await createClient('Admin List Client');
    const store = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '77',
      name: 'Admin List Store',
      city: 'Girona',
    });
    expect(store.statusCode).toBe(201);
    const facility = await post('/api/v1/facilities', adminCookie, {
      clientId,
      name: 'Admin List Facility',
      entry: 1,
      docks: ALL_DOCKS,
    });
    expect(facility.statusCode).toBe(201);

    const stores = await listBody('/api/v1/admin/stores?q=Admin%20List%20Store');
    expect(stores.items[0]).toMatchObject({ clientId, shopCode: '77', name: 'Admin List Store', city: 'Girona' });

    const facilities = await listBody('/api/v1/admin/facilities?q=Admin%20List%20Facility');
    expect(facilities.items[0]).toMatchObject({ clientId, name: 'Admin List Facility', entry: 1 });
    expect((facilities.items[0] ?? {})['docks']).toEqual(ALL_DOCKS);
  });

  it('rejects invalid limit and offset with 400 VALIDATION_ERROR', async () => {
    for (const query of ['limit=0', 'limit=201', 'offset=-1', 'limit=nope']) {
      const response = await get(`/api/v1/admin/clients?${query}`, adminCookie);
      expect(response.statusCode, query).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('answers drivers, employees and anonymous callers with 403/401', async () => {
    for (const cookie of [driverCookie, employeeCookie]) {
      const denied = await get('/api/v1/admin/clients', cookie);
      expect(denied.statusCode).toBe(403);
      expect(denied.json()).toMatchObject({ code: 'FORBIDDEN' });
    }
    const anonymous = await get('/api/v1/admin/clients', '');
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('audit_log diff column', () => {
  it('stores diffs as proper jsonb objects, not double-encoded strings', async () => {
    const clientId = await createClient('Jsonb Client');

    const rows = await auditsOf('client', clientId);
    const diff = first(rows).diff;
    expect(diff).not.toBeNull();
    expect(typeof diff).not.toBe('string');
    expect(diff).toMatchObject({ name: 'Jsonb Client' });
  });
});

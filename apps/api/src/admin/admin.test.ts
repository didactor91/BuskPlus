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
import {
  linkUserClient,
  makeStop,
  makeTripPayload,
  seedTruck,
  setUserDefaultClient,
} from '../trips/test-helpers';

let h: AuthHarness;
let app: FastifyInstance;

let adminCookie: string;
let driverCookie: string;
let employeeCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  await seedUser(h.sql, h.config, {
    email: 'admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Admin',
  });
  await seedUser(h.sql, h.config, {
    email: 'driver@example.com',
    password: 'pw-driver',
    role: 'driver',
    name: 'Driver',
  });
  await seedUser(h.sql, h.config, {
    email: 'employee@example.com',
    password: 'pw-emp',
    role: 'employee',
    name: 'Employee',
  });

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
      [
        '/api/v1/users',
        { role: 'driver', name: 'X', email: 'x@example.com', password: 'password-1' },
      ],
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

    const renamed = await patch(`/api/v1/clients/${clientId}`, adminCookie, {
      name: 'Client Alpha 2',
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: 'Client Alpha 2' });

    const deleted = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(deleted.statusCode).toBe(204);
    const gone = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(gone.statusCode).toBe(404);

    const audits = await auditsOf('client', clientId);
    expect(audits.map((row) => row.action)).toEqual([
      'client.created',
      'client.updated',
      'client.deleted',
    ]);
    expect(audits[0]?.actor_id).not.toBeNull();
  });

  it('validates the payload with 400 VALIDATION_ERROR', async () => {
    const response = await post('/api/v1/clients', adminCookie, { name: '' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects deleting a client still referenced by a store with 409', async () => {
    const clientId = await createClient('Client Referenced');
    const store = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '01',
      name: 'Anchor Store',
    });
    expect(store.statusCode).toBe(201);

    const deleted = await del(`/api/v1/clients/${clientId}`, adminCookie);
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json()).toMatchObject({ code: 'CLIENT_IN_USE' });
  });
});

// --- trucks --------------------------------------------------------------------

describe('POST/PATCH/DELETE /trucks (admin)', () => {
  it('creates, rejects duplicate plates, patches and deletes; audits each write', async () => {
    const created = await post('/api/v1/trucks', adminCookie, {
      plate: '0001-TST',
      alias: 'Truck One',
    });
    expect(created.statusCode).toBe(201);
    const truck = created.json() as {
      id: string;
      plate: string;
      alias: string | null;
      active: boolean;
    };
    expect(truck).toMatchObject({ plate: '0001-TST', alias: 'Truck One', active: true });

    const duplicate = await post('/api/v1/trucks', adminCookie, { plate: '0001-TST' });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'TRUCK_EXISTS' });

    const patched = await patch(`/api/v1/trucks/${truck.id}`, adminCookie, {
      alias: 'Renamed',
      active: false,
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ alias: 'Renamed', active: false });

    expect((await del(`/api/v1/trucks/${truck.id}`, adminCookie)).statusCode).toBe(204);

    const audits = await auditsOf('truck', truck.id);
    expect(audits.map((row) => row.action)).toEqual([
      'truck.created',
      'truck.updated',
      'truck.deleted',
    ]);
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

    const duplicate = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '44',
      name: 'Another',
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'STORE_EXISTS' });

    const patched = await patch(`/api/v1/stores/${storeId}`, adminCookie, {
      name: 'Store Renamed',
      hasWifi: false,
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ name: 'Store Renamed', hasWifi: false, shopCode: '44' });

    expect((await del(`/api/v1/stores/${storeId}`, adminCookie)).statusCode).toBe(204);

    const audits = await auditsOf('store', storeId);
    expect(audits.map((row) => row.action)).toEqual([
      'store.created',
      'store.updated',
      'store.deleted',
    ]);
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

    const duplicate = await post(
      '/api/v1/facilities',
      adminCookie,
      facilityPayload({ clientId, id: facilityId }),
    );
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
    expect(audits.map((row) => row.action)).toEqual([
      'facility.created',
      'facility.updated',
      'facility.deleted',
    ]);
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
    const created = await post('/api/v1/trucks', adminCookie, {
      plate: '2100-LST',
      alias: 'List Truck',
    });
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
    expect(stores.items[0]).toMatchObject({
      clientId,
      shopCode: '77',
      name: 'Admin List Store',
      city: 'Girona',
    });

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

// --- edge classes added with the coverage hardening (T-000/S2) ---------------------

describe('admin malformed and unknown ids (never a 500)', () => {
  it('answers 404 NOT_FOUND for malformed ids on every admin entity route', async () => {
    const cases: readonly (readonly [string, 'patch' | 'delete'])[] = [
      ['/api/v1/clients/not-a-uuid', 'patch'],
      ['/api/v1/clients/not-a-uuid', 'delete'],
      ['/api/v1/trucks/not-a-uuid', 'patch'],
      ['/api/v1/trucks/not-a-uuid', 'delete'],
      ['/api/v1/stores/not-a-uuid', 'patch'],
      ['/api/v1/stores/not-a-uuid', 'delete'],
      ['/api/v1/facilities/not-a-uuid', 'patch'],
      ['/api/v1/facilities/not-a-uuid', 'delete'],
      ['/api/v1/users/not-a-uuid', 'patch'],
      ['/api/v1/users/not-a-uuid', 'delete'],
    ];
    for (const [url, method] of cases) {
      const response =
        method === 'patch'
          ? await patch(url, adminCookie, { name: 'X' })
          : await del(url, adminCookie);
      expect(response.statusCode, `${method} ${url}`).toBe(404);
      expect(response.json()).toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});

describe('refuel list filters (driver and admin routes)', () => {
  it('rejects a non-uuid driver filter with 400 on both routes', async () => {
    for (const url of ['/api/v1/admin/refuels', '/api/v1/refuels']) {
      const response = await get(`${url}?driver=not-a-uuid`, adminCookie);
      expect(response.statusCode, url).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('rejects non-date from and to filters with 400 on both routes', async () => {
    for (const url of ['/api/v1/admin/refuels', '/api/v1/refuels']) {
      for (const query of ['from=2026-13-99', 'to=next-tuesday']) {
        const response = await get(`${url}?${query}`, adminCookie);
        expect(response.statusCode, `${url}?${query}`).toBe(400);
        expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    }
  });
});

describe('PATCH merge semantics (absent and null fields)', () => {
  it('rejects an empty client patch with 400 (the schema requires at least name)', async () => {
    const clientId = await createClient('Merge Client');
    const response = await patch(`/api/v1/clients/${clientId}`, adminCookie, {});
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('clears the truck alias with null and restores it with a value', async () => {
    const created = await post('/api/v1/trucks', adminCookie, {
      plate: '4000-MRG',
      alias: 'Merge Truck',
    });
    expect(created.statusCode).toBe(201);
    const truck = created.json() as { id: string; plate: string };

    const cleared = await patch(`/api/v1/trucks/${truck.id}`, adminCookie, { alias: null });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ alias: null, plate: '4000-MRG' });

    const reactivated = await patch(`/api/v1/trucks/${truck.id}`, adminCookie, {
      alias: 'Back',
      active: true,
    });
    expect(reactivated.json()).toMatchObject({ alias: 'Back', active: true });
  });

  it('clears nullable store fields with null and keeps the rest', async () => {
    const clientId = await createClient('Store Merge Client');
    const created = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '55',
      name: 'Merge Store',
      address: 'Carrer 1',
      city: 'Girona',
      lat: 41.9,
      lng: 2.8,
      phone: '972000001',
      opening: 'L-D',
      hasWifi: true,
    });
    expect(created.statusCode).toBe(201);
    const store = created.json() as { id: string };

    const cleared = await patch(`/api/v1/stores/${store.id}`, adminCookie, {
      address: null,
      city: null,
      lat: null,
      lng: null,
      phone: null,
      opening: null,
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({
      address: null,
      city: null,
      lat: null,
      lng: null,
      phone: null,
      opening: null,
      name: 'Merge Store', // untouched field stays
      shopCode: '55',
    });
  });

  it('patches facility name and entry independently', async () => {
    const clientId = await createClient('Facility Merge Client');
    const created = await post('/api/v1/facilities', adminCookie, {
      clientId,
      name: 'Facility Merge',
      entry: 1,
      docks: ALL_DOCKS,
    });
    expect(created.statusCode).toBe(201);
    const facility = created.json() as { id: string };

    const renamed = await patch(`/api/v1/facilities/${facility.id}`, adminCookie, {
      name: 'Facility Renamed',
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: 'Facility Renamed', entry: 1 });

    const moved = await patch(`/api/v1/facilities/${facility.id}`, adminCookie, { entry: 5 });
    expect(moved.json()).toMatchObject({ name: 'Facility Renamed', entry: 5 });
  });
});

describe('user field validation and merges (admin)', () => {
  async function createUser(payload: Record<string, unknown>): Promise<InjectResult> {
    return post('/api/v1/users', adminCookie, {
      role: 'employee',
      name: 'Validated User',
      email: `validated-${crypto.randomUUID()}@example.com`,
      password: 'password-1',
      ...payload,
    });
  }

  it('rejects an unknown defaultTruckId and defaultClientId with 400', async () => {
    const truck = await createUser({ defaultTruckId: crypto.randomUUID() });
    expect(truck.statusCode).toBe(400);
    expect(truck.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const client = await createUser({ defaultClientId: crypto.randomUUID() });
    expect(client.statusCode).toBe(400);
    expect(client.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects clientIds referencing a missing client with 400', async () => {
    const response = await createUser({ clientIds: [crypto.randomUUID()] });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('clears phone with null, stores dni and clears the default truck/client ids', async () => {
    const created = await createUser({ phone: '972000002', dni: '12345678Z' });
    expect(created.statusCode).toBe(201);
    const user = created.json() as { id: string };

    const cleared = await patch(`/api/v1/users/${user.id}`, adminCookie, {
      phone: null,
      defaultTruckId: null,
      defaultClientId: null,
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ phone: null, dni: '12345678Z' });
  });

  it('rejects changing an email to one another user already uses with 409 EMAIL_TAKEN', async () => {
    const emailA = `taken-a-${crypto.randomUUID()}@example.com`;
    const userA = await createUser({ email: emailA });
    expect(userA.statusCode).toBe(201);
    const a = userA.json() as { id: string };

    const userB = await createUser({ email: `taken-b-${crypto.randomUUID()}@example.com` });
    const b = userB.json() as { id: string };

    const conflict = await patch(`/api/v1/users/${b.id}`, adminCookie, { email: emailA });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ code: 'EMAIL_TAKEN' });

    // the conflicting patch leaves both users untouched
    const kept = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM users WHERE email_enc IS NOT NULL AND id = ${b.id}`;
    expect(first(kept).n).toBe(1);
    void a;
  });
});

describe('cross-entity conflicts', () => {
  it('rejects deleting a store still referenced by a trip stop with 409 STORE_IN_USE', async () => {
    const clientId = await createClient('Trip Store Client');
    const store = await post('/api/v1/stores', adminCookie, {
      clientId,
      shopCode: '99',
      name: 'Referenced Store',
    });
    expect(store.statusCode).toBe(201);
    const storeId = (store.json() as { id: string }).id;

    const truckId = await seedTruck(h.sql, '9000-REF', 'Ref truck');
    const driverId = first(
      await h.sql<{ id: string }[]>`SELECT id FROM users WHERE name = 'Driver'`,
    ).id;
    await linkUserClient(h.sql, driverId, clientId);
    await setUserDefaultClient(h.sql, driverId, clientId);

    const opened = await post(
      '/api/v1/trips',
      driverCookie,
      makeTripPayload(truckId, {
        clientId,
        stops: [makeStop(storeId, { docks: { A: 2 } })],
      }),
    );
    expect(opened.statusCode).toBe(201);

    const deleted = await del(`/api/v1/stores/${storeId}`, adminCookie);
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json()).toMatchObject({ code: 'STORE_IN_USE' });
  });

  it('rejects creating a refuel for an unknown truck with 400', async () => {
    const response = await post('/api/v1/refuels', driverCookie, {
      id: crypto.randomUUID(),
      truckId: crypto.randomUUID(),
      refuelDate: '2026-03-10',
      km: 120_000,
      liters: 40,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('admin text filter (q)', () => {
  it('disables the filter for an empty q and matches % literally', async () => {
    const all = await listBody('/api/v1/admin/clients?q=');
    expect(all.items.length).toBe(all.total);
    expect(all.total).toBeGreaterThan(0);

    await createClient('Escape % Client');
    const literal = await listBody('/api/v1/admin/clients?q=Escape%20%25%20Client');
    expect(literal.total).toBeGreaterThanOrEqual(1);
    expect(literal.items[0]).toMatchObject({ name: 'Escape % Client' });
  });
});

describe('PATCH unique conflicts (admin)', () => {
  it('maps renaming a client to an existing name to 409 CLIENT_EXISTS', async () => {
    const first = await createClient('Conflict A');
    await createClient('Conflict B');

    const response = await patch(`/api/v1/clients/${first}`, adminCookie, { name: 'Conflict B' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'CLIENT_EXISTS' });
  });

  it('maps changing a truck plate to an existing plate to 409 TRUCK_EXISTS', async () => {
    const one = await post('/api/v1/trucks', adminCookie, { plate: '7001-AAA' });
    expect(one.statusCode).toBe(201);
    const firstId = (one.json() as { id: string }).id;
    const two = await post('/api/v1/trucks', adminCookie, { plate: '7002-BBB' });
    expect(two.statusCode).toBe(201);

    const response = await patch(`/api/v1/trucks/${firstId}`, adminCookie, { plate: '7002-BBB' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'TRUCK_EXISTS' });
  });
});

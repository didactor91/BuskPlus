/**
 * T-103 · catalog routes (TDD §8: `GET /api/v1/stores`, `GET
 * /api/v1/facilities/:id`): authenticated catalog reads filtered by the
 * caller's clients, with ETag revalidation and private caching — against a
 * real PostgreSQL container (TDD §10), reusing the auth test harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
import type { Sql } from 'postgres';

let h: AuthHarness;
let app: ReturnType<typeof makeAuthApp>;

/** Client A owns the driver and most of the catalog. */
let clientA: string;
/** Client B owns a second store and facility the driver must not see. */
let clientB: string;
let storeA1: string;
let storeA2: string;
let storeB1: string;
let facilityA: string;
let facilityB: string;

let driverACookie: string;
let driverBCookie: string;
let adminCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  clientA = await seedClient(h.sql, 'Client A');
  clientB = await seedClient(h.sql, 'Client B');

  storeA1 = await seedStore(h.sql, clientA, {
    shopCode: '09',
    name: 'PlusFresc Store A1',
    city: 'Girona',
    hasWifi: true,
  });
  storeA2 = await seedStore(h.sql, clientA, {
    shopCode: '44',
    name: 'PlusFresc Store A2',
    city: 'Salt',
    active: false,
  });
  storeB1 = await seedStore(h.sql, clientB, {
    shopCode: '77',
    name: 'PlusFresc Store B1',
    city: 'Figueres',
  });

  facilityA = await seedFacility(h.sql, clientA, 'SUPSA A', 160);
  facilityB = await seedFacility(h.sql, clientB, 'SUPSA B', 100);

  const driverA = await seedUser(h.sql, h.config, {
    email: 'driver-a@example.com',
    password: 'pw-driver-a',
    role: 'driver',
    name: 'Driver A',
  });
  await linkUserClient(h.sql, driverA, clientA);

  const driverB = await seedUser(h.sql, h.config, {
    email: 'driver-b@example.com',
    password: 'pw-driver-b',
    role: 'driver',
    name: 'Driver B',
  });
  await linkUserClient(h.sql, driverB, clientB);

  await seedUser(h.sql, h.config, {
    email: 'admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Admin',
  });

  driverACookie = await loginCookie(app, 'driver-a@example.com', 'pw-driver-a');
  driverBCookie = await loginCookie(app, 'driver-b@example.com', 'pw-driver-b');
  adminCookie = await loginCookie(app, 'admin@example.com', 'pw-admin');
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

// --- seed helpers (test-local, parameterized SQL) ---------------------------

async function seedClient(sql: Sql, name: string): Promise<string> {
  const rows = await sql<
    { id: string }[]
  >`INSERT INTO clients (name) VALUES (${name}) RETURNING id`;
  return first(rows).id;
}

interface StoreSeed {
  readonly shopCode: string;
  readonly name: string;
  readonly city?: string;
  readonly hasWifi?: boolean;
  readonly active?: boolean;
}

async function seedStore(sql: Sql, clientId: string, seed: StoreSeed): Promise<string> {
  const rows = await sql<
    { id: string }[]
  >`INSERT INTO stores (client_id, shop_code, name, city, has_wifi, active)
    VALUES (${clientId}, ${seed.shopCode}, ${seed.name}, ${seed.city ?? null}, ${seed.hasWifi ?? false}, ${seed.active ?? true})
    RETURNING id`;
  return first(rows).id;
}

/** The seven standard docks of the reference facility (03-DOMAIN-PLANNER-SPEC §2). */
const DOCKS: readonly { code: string; name: string; kind: string; pos: number }[] = [
  { code: 'A', name: 'Seco abajo (pesados)', kind: 'dry', pos: 230 },
  { code: 'B', name: 'Seco arriba', kind: 'dry', pos: 90 },
  { code: 'C', name: 'Pescado', kind: 'fresh', pos: 40 },
  { code: 'D', name: 'Descarga (vacíos)', kind: 'unload', pos: 0 },
  { code: 'E', name: 'Verdura', kind: 'fresh', pos: 25 },
  { code: 'F', name: 'Carne', kind: 'fresh', pos: 430 },
  { code: 'G', name: 'Oficina (Deca de envío)', kind: 'office', pos: 85 },
];

async function seedFacility(
  sql: Sql,
  clientId: string,
  name: string,
  entryPos: number,
): Promise<string> {
  const rows = await sql<{ id: string }[]>`INSERT INTO facilities (client_id, name, entry_pos)
    VALUES (${clientId}, ${name}, ${entryPos}) RETURNING id`;
  const id = first(rows).id;
  for (const dock of DOCKS) {
    await sql`INSERT INTO docks (facility_id, code, name, kind, pos)
      VALUES (${id}, ${dock.code}, ${dock.name}, ${dock.kind}, ${dock.pos})`;
  }
  return id;
}

async function linkUserClient(sql: Sql, userId: string, clientId: string): Promise<void> {
  await sql`INSERT INTO user_clients (user_id, client_id) VALUES (${userId}, ${clientId})`;
}

// --- response helpers -------------------------------------------------------

function expectJsonArray(response: InjectResult): readonly Record<string, unknown>[] {
  const body: unknown = response.json();
  if (!Array.isArray(body)) {
    throw new Error(`expected a JSON array, got: ${response.body.slice(0, 200)}`);
  }
  return body;
}

function expectJsonObject(response: InjectResult): Record<string, unknown> {
  const body: unknown = response.json();
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(`expected a JSON object, got: ${response.body.slice(0, 200)}`);
  }
  return body;
}

describe('GET /api/v1/stores (TDD §8)', () => {
  it('requires a session: 401 without a cookie and with a bogus one', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/stores' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const bogus = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: 'bp_session=not-a-real-token' },
    });
    expect(bogus.statusCode).toBe(401);
    expect(bogus.json().code).toBe('UNAUTHENTICATED');
  });

  it('returns only the stores of the clients the driver belongs to, as the store contract', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.headers['cache-control']).toContain('private');

    const stores = expectJsonArray(response);
    expect(stores).toHaveLength(2);
    const names = stores.map((store) => store.name);
    expect(names).toContain('PlusFresc Store A1');
    expect(names).toContain('PlusFresc Store A2');
    expect(JSON.stringify(names)).not.toContain('Store B1');
    expect(stores.find((store) => store.id === storeB1)).toBeUndefined();

    expect(Object.keys(stores[0] ?? {}).sort()).toEqual(
      [
        'active',
        'address',
        'city',
        'clientId',
        'hasWifi',
        'id',
        'lat',
        'lng',
        'name',
        'opening',
        'phone',
        'shopCode',
      ].sort(),
    );
    expect(stores.find((store) => store.id === storeA1)).toMatchObject({
      id: storeA1,
      clientId: clientA,
      shopCode: '09',
      name: 'PlusFresc Store A1',
      city: 'Girona',
      hasWifi: true,
      active: true,
    });
    expect(stores.find((store) => store.id === storeA2)).toMatchObject({ active: false });
  });

  it('lets admin see all stores, including clients they do not belong to', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: adminCookie },
    });

    expect(response.statusCode).toBe(200);
    const stores = expectJsonArray(response);
    expect(stores).toHaveLength(3);
    expect(stores.map((store) => store.clientId)).toEqual(
      expect.arrayContaining([clientA, clientB]),
    );
  });

  it('sends a stable ETag that changes when the data changes', async () => {
    const first1 = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie },
    });
    const first2 = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie },
    });

    const etag1 = first1.headers.etag;
    expect(typeof etag1).toBe('string');
    expect(String(etag1).startsWith('"')).toBe(true);
    expect(String(etag1).endsWith('"')).toBe(true);
    expect(etag1).toBe(first2.headers.etag);

    await h.sql`UPDATE stores SET name = ${'PlusFresc Store A1 renamed'} WHERE id = ${storeA1}`;
    const changed = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie },
    });
    expect(changed.headers.etag).toBeDefined();
    expect(changed.headers.etag).not.toBe(etag1);

    // restore the original name so later assertions stay predictable
    await h.sql`UPDATE stores SET name = ${'PlusFresc Store A1'} WHERE id = ${storeA1}`;
  });

  it('answers 304 with an empty body when If-None-Match matches the ETag', async () => {
    const first = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie },
    });
    const etag = String(first.headers.etag);

    const revalidated = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie, 'if-none-match': etag },
    });

    expect(revalidated.statusCode).toBe(304);
    expect(revalidated.body).toBe('');
    expect(revalidated.headers.etag).toBe(etag);
    expect(String(revalidated.headers['cache-control'])).toContain('private');
  });

  it('answers 200 when If-None-Match does not match', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie, 'if-none-match': '"0000000000-deadbeef"' },
    });
    expect(response.statusCode).toBe(200);
    expect(expectJsonArray(response)).toHaveLength(2);
  });

  it('matches the star form for every representation (RFC 9110)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie, 'if-none-match': '*' },
    });
    expect(response.statusCode).toBe(304);
    expect(response.body).toBe('');
  });

  it('answers 200 for a blank If-None-Match header (blank never revalidates)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/stores',
      headers: { cookie: driverACookie, 'if-none-match': '' },
    });
    expect(response.statusCode).toBe(200);
    expect(expectJsonArray(response)).toHaveLength(2);
  });
});

describe('GET /api/v1/facilities/:id (TDD §8)', () => {
  it('requires a session: 401 without a cookie', async () => {
    const response = await app.inject({ method: 'GET', url: `/api/v1/facilities/${facilityA}` });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('returns the facility with its docks for a member user, with ETag and 304 revalidation', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${facilityA}`,
      headers: { cookie: driverACookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.headers['cache-control']).toContain('private');

    const facility = expectJsonObject(response);
    expect(facility).toMatchObject({
      id: facilityA,
      clientId: clientA,
      name: 'SUPSA A',
      entry: 160,
    });
    expect(facility.docks).toEqual({ A: 230, B: 90, C: 40, D: 0, E: 25, F: 430, G: 85 });

    const etag = String(response.headers.etag);
    expect(etag.startsWith('"')).toBe(true);
    const revalidated = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${facilityA}`,
      headers: { cookie: driverACookie, 'if-none-match': etag },
    });
    expect(revalidated.statusCode).toBe(304);
    expect(revalidated.body).toBe('');
    expect(revalidated.headers.etag).toBe(etag);
  });

  it('answers 404 for an unknown facility', async () => {
    const unknownId = crypto.randomUUID();
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${unknownId}`,
      headers: { cookie: driverACookie },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('answers 404 for a malformed id instead of a 500', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/facilities/not-a-uuid',
      headers: { cookie: driverACookie },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it("denies another client's facility with 404, never disclosing existence (no IDOR)", async () => {
    const denied = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${facilityA}`,
      headers: { cookie: driverBCookie },
    });
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).toMatchObject({ status: 404, code: 'NOT_FOUND' });

    // same problem as the unknown-id case: no existence leak
    const unknownId = crypto.randomUUID();
    const unknown = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${unknownId}`,
      headers: { cookie: driverBCookie },
    });
    expect(unknown.json().code).toBe(denied.json().code);
    expect(unknown.json().detail).toBe(denied.json().detail);
  });

  it('lets admin read the facility of any client', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/facilities/${facilityB}`,
      headers: { cookie: adminCookie },
    });
    expect(response.statusCode).toBe(200);
    expect(expectJsonObject(response)).toMatchObject({
      id: facilityB,
      clientId: clientB,
      name: 'SUPSA B',
      entry: 100,
    });
  });

  it('answers an opaque 500 when a stored dock code violates the contract', async () => {
    // Corrupt the stored data directly (no HTTP path can create this row).
    await h.sql`INSERT INTO docks (facility_id, code, name, kind, pos)
      VALUES (${facilityA}, 'Z', 'corrupto', 'dry', 999)`;
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/facilities/${facilityA}`,
        headers: { cookie: driverACookie },
      });

      expect(response.statusCode).toBe(500);
      const body = response.json();
      expect(body).toMatchObject({ type: 'about:blank', status: 500, code: 'INTERNAL_ERROR' });
      // the corrupt code and the raw error never leak
      expect(response.body).not.toContain('Z');
      expect(response.body).not.toContain('unknown dock');
    } finally {
      await h.sql`DELETE FROM docks WHERE facility_id = ${facilityA} AND code = 'Z'`;
    }
  });
});

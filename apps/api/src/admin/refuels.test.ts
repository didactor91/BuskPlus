/**
 * T-200 · refuel routes (TDD §8: `POST /refuels`, `GET /refuels` for
 * driver+admin, authorization by role and resource ownership) against a real
 * PostgreSQL container (auth test harness).
 *
 * - Drivers create and read only their own refuels; admins everything.
 * - The truck must exist; liters must be positive (DB CHECK honored).
 * - Every write leaves an `audit_log` row.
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
let driverACookie: string;
let driverBCookie: string;
let employeeCookie: string;

let adminId: string;
let driverAId: string;
let driverBId: string;
let truckId: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  await seedUser(h.sql, h.config, {
    email: 'employee@example.com',
    password: 'pw-emp',
    role: 'employee',
    name: 'Employee',
  });
  adminId = await seedUser(h.sql, h.config, {
    email: 'admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Admin',
  });
  driverAId = await seedUser(h.sql, h.config, {
    email: 'driver-a@example.com',
    password: 'pw-a',
    role: 'driver',
    name: 'Driver A',
  });
  driverBId = await seedUser(h.sql, h.config, {
    email: 'driver-b@example.com',
    password: 'pw-b',
    role: 'driver',
    name: 'Driver B',
  });

  truckId = first(
    await h.sql<
      { id: string }[]
    >`INSERT INTO trucks (plate, alias) VALUES ('7788-RFL', 'Refuel Truck') RETURNING id`,
  ).id;

  adminCookie = await loginCookie(app, 'admin@example.com', 'pw-admin');
  driverACookie = await loginCookie(app, 'driver-a@example.com', 'pw-a');
  driverBCookie = await loginCookie(app, 'driver-b@example.com', 'pw-b');
  employeeCookie = await loginCookie(app, 'employee@example.com', 'pw-emp');
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

function post(url: string, cookie: string, payload: object): Promise<InjectResult> {
  return app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload,
  });
}

function get(url: string, cookie: string): Promise<InjectResult> {
  return app.inject({ method: 'GET', url, headers: { cookie } });
}

function uuidv7(): string {
  const hex = crypto.randomUUID().replace(/-/g, '');
  const bytes = Buffer.from(hex, 'hex');
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const out = bytes.toString('hex');
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}-${out.slice(16, 20)}-${out.slice(20)}`;
}

function refuelPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: uuidv7(),
    truckId,
    refuelDate: '2026-03-12',
    km: 120_500,
    liters: 45.5,
    ...overrides,
  };
}

interface RefuelDto {
  readonly id: string;
  readonly driverId: string;
  readonly truckId: string;
  readonly refuelDate: string;
  readonly km: number;
  readonly liters: number;
}

function refuelOf(response: InjectResult): RefuelDto {
  return response.json() as RefuelDto;
}

describe('POST /refuels (driver, admin)', () => {
  it('a driver creates a refuel of their own; the id is client-generated', async () => {
    const response = await post('/api/v1/refuels', driverACookie, refuelPayload());
    expect(response.statusCode).toBe(201);
    const refuel = refuelOf(response);
    expect(refuel).toMatchObject({
      driverId: driverAId,
      truckId,
      refuelDate: '2026-03-12',
      km: 120_500,
      liters: 45.5,
    });

    const replay = await post('/api/v1/refuels', driverACookie, refuelPayload({ id: refuel.id }));
    expect(replay.statusCode).toBe(409);
    expect(replay.json()).toMatchObject({ code: 'REFUEL_EXISTS' });

    const audits = await h.sql<
      { action: string }[]
    >`SELECT action FROM audit_log WHERE entity = 'refuel' AND entity_id = ${refuel.id}`;
    expect(audits.map((row) => row.action)).toEqual(['refuel.created']);
  });

  it('an admin can create a refuel for a driver; a driver cannot forge another driver', async () => {
    const forDriver = await post(
      '/api/v1/refuels',
      adminCookie,
      refuelPayload({ driverId: driverBId }),
    );
    expect(forDriver.statusCode).toBe(201);
    expect(refuelOf(forDriver)).toMatchObject({ driverId: driverBId });

    const selfByDefault = await post('/api/v1/refuels', adminCookie, refuelPayload());
    expect(selfByDefault.statusCode).toBe(201);
    expect(refuelOf(selfByDefault).driverId).not.toBe(driverBId);

    const forged = await post(
      '/api/v1/refuels',
      driverACookie,
      refuelPayload({ driverId: driverBId }),
    );
    expect(forged.statusCode).toBe(403);
    expect(forged.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('validates truck existence, liters and dates', async () => {
    const unknownTruck = await post(
      '/api/v1/refuels',
      driverACookie,
      refuelPayload({ truckId: crypto.randomUUID() }),
    );
    expect(unknownTruck.statusCode).toBe(400);
    expect(unknownTruck.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const zeroLiters = await post('/api/v1/refuels', driverACookie, refuelPayload({ liters: 0 }));
    expect(zeroLiters.statusCode).toBe(400);

    const badDate = await post(
      '/api/v1/refuels',
      driverACookie,
      refuelPayload({ refuelDate: '12/03/2026' }),
    );
    expect(badDate.statusCode).toBe(400);

    const badId = await post(
      '/api/v1/refuels',
      driverACookie,
      refuelPayload({ id: crypto.randomUUID() }),
    );
    expect(badId.statusCode).toBe(400);
  });

  it('denies employees and anonymous callers', async () => {
    const denied = await post('/api/v1/refuels', employeeCookie, refuelPayload());
    expect(denied.statusCode).toBe(403);

    const anonymous = await post('/api/v1/refuels', '', refuelPayload());
    expect(anonymous.statusCode).toBe(401);
  });
});

// --- T-210 · GET /api/v1/admin/refuels (admin-only paged list) ---------------------

describe('GET /api/v1/admin/refuels (admin list, T-210)', () => {
  it('lists refuels with the paged shape and the driver filter', async () => {
    const list = await get('/api/v1/admin/refuels', adminCookie);
    expect(list.statusCode).toBe(200);
    const body = list.json() as { items: readonly RefuelDto[]; total: number };
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.total).toBeGreaterThanOrEqual(body.items.length);
    for (const refuel of body.items) {
      expect(refuel).toMatchObject({
        id: expect.any(String),
        driverId: expect.any(String),
        truckId,
        refuelDate: expect.any(String),
        km: expect.any(Number),
        liters: expect.any(Number),
      });
    }

    const forDriver = await get(`/api/v1/admin/refuels?driver=${driverBId}`, adminCookie);
    expect(forDriver.statusCode).toBe(200);
    for (const refuel of (forDriver.json() as { items: readonly RefuelDto[] }).items) {
      expect(refuel.driverId).toBe(driverBId);
    }
  });

  it('paginates with limit and offset', async () => {
    const page = await get('/api/v1/admin/refuels?limit=1&offset=0', adminCookie);
    expect(page.statusCode).toBe(200);
    const body = page.json() as { items: readonly RefuelDto[]; total: number };
    expect(body.items.length).toBeLessThanOrEqual(1);
    expect(body.total).toBeGreaterThanOrEqual(1);
  });

  it('rejects drivers and employees with 403 (admin only)', async () => {
    for (const cookie of [driverACookie, employeeCookie]) {
      const denied = await get('/api/v1/admin/refuels', cookie);
      expect(denied.statusCode).toBe(403);
      expect(denied.json()).toMatchObject({ code: 'FORBIDDEN' });
    }
  });
});

describe('GET /refuels (driver own, admin all)', () => {
  it('a driver sees only their own refuels; admins see all', async () => {
    const own = await get('/api/v1/refuels', driverACookie);
    expect(own.statusCode).toBe(200);
    const ownList = own.json() as RefuelDto[];
    expect(ownList.length).toBeGreaterThan(0);
    for (const refuel of ownList) {
      expect(refuel.driverId).toBe(driverAId);
    }

    const all = await get('/api/v1/refuels', adminCookie);
    expect(all.statusCode).toBe(200);
    const allList = all.json() as RefuelDto[];
    expect(allList.length).toBeGreaterThan(ownList.length);
    expect(new Set(allList.map((refuel) => refuel.driverId))).toEqual(
      new Set([driverAId, driverBId, adminId]),
    );
  });

  it('a driver may not filter by another driver; admins may', async () => {
    const denied = await get(`/api/v1/refuels?driver=${driverBId}`, driverACookie);
    expect(denied.statusCode).toBe(403);

    const filtered = await get(`/api/v1/refuels?driver=${driverBId}`, adminCookie);
    expect(filtered.statusCode).toBe(200);
    for (const refuel of filtered.json() as RefuelDto[]) {
      expect(refuel.driverId).toBe(driverBId);
    }
  });

  it('filters by inclusive date range', async () => {
    await post(
      '/api/v1/refuels',
      driverBCookie,
      refuelPayload({ refuelDate: '2026-02-01', km: 90_000, liters: 30 }),
    );
    await post(
      '/api/v1/refuels',
      driverBCookie,
      refuelPayload({ refuelDate: '2026-02-20', km: 95_000, liters: 31 }),
    );

    const february = await get('/api/v1/refuels?from=2026-02-01&to=2026-02-28', adminCookie);
    expect(february.statusCode).toBe(200);
    const dates = (february.json() as RefuelDto[]).map((refuel) => refuel.refuelDate);
    expect(dates).toContain('2026-02-01');
    expect(dates).toContain('2026-02-20');
    expect(dates).not.toContain('2026-03-12');

    const singleDay = await get('/api/v1/refuels?from=2026-02-01&to=2026-02-01', driverBCookie);
    const singleDates = (singleDay.json() as RefuelDto[]).map((refuel) => refuel.refuelDate);
    expect(singleDates).toEqual(['2026-02-01']);
  });

  it('answers employees with 403', async () => {
    const denied = await get('/api/v1/refuels', employeeCookie);
    expect(denied.statusCode).toBe(403);
  });
});

/**
 * T-102 · auth guards (TDD §8): role-based authorization and the
 * resource-ownership check that denies IDOR, exercised against a real
 * PostgreSQL container through fixture routes wired with the public helpers.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { AppError } from '../core/errors';
import { assertOwnership, authGuard, requireUser, roleGuard } from './guards';
import {
  first,
  loginCookie,
  makeAuthApp,
  seedUser,
  startAuthHarness,
  stopAuthHarness,
  type AuthHarness,
} from './testing';

let h: AuthHarness;

beforeAll(async () => {
  h = await startAuthHarness();
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

function makeGuardedApp(): FastifyInstance {
  const app = makeAuthApp(h);

  app.get('/test/admin-only', { preHandler: [authGuard(h.sql), roleGuard('admin')] }, async () => ({
    ok: true,
  }));

  app.get<{ Params: { id: string } }>(
    '/test/trips/:id',
    { preHandler: authGuard(h.sql) },
    async (request) => {
      const rows = await h.sql<
        { driver_id: string }[]
      >`SELECT driver_id FROM trips WHERE id = ${request.params.id}`;
      const trip = rows[0];
      if (trip === undefined) {
        throw new AppError({ code: 'NOT_FOUND', status: 404, title: 'Not Found' });
      }
      assertOwnership(requireUser(request), trip.driver_id, 'trip');
      return { ok: true };
    },
  );

  return app;
}

interface TripFixture {
  readonly userId: string;
  readonly tripId: string;
}

async function createTripFixture(
  suffix: string,
  email: string,
  password: string,
  role: 'driver' | 'admin',
): Promise<TripFixture> {
  const clientId = first(
    await h.sql<
      { id: string }[]
    >`INSERT INTO clients (name) VALUES (${'client-' + suffix}) RETURNING id`,
  ).id;
  const truckId = first(
    await h.sql<
      { id: string }[]
    >`INSERT INTO trucks (plate) VALUES (${'P-' + suffix}) RETURNING id`,
  ).id;
  const userId = await seedUser(h.sql, h.config, { email, password, role, name: suffix });
  const tripId = first(
    await h.sql<
      { id: string }[]
    >`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, km_start)
      VALUES (${randomUUID()}, ${clientId}, ${userId}, ${truckId}, '2026-01-20', 1000) RETURNING id`,
  ).id;
  return { userId, tripId };
}

describe('roleGuard (TDD §8: authorization by role)', () => {
  it('lets admin through and denies employee and driver', async () => {
    await seedUser(h.sql, h.config, {
      email: 'role-admin@example.com',
      password: 'pw-admin',
      role: 'admin',
      name: 'Admin',
    });
    await seedUser(h.sql, h.config, {
      email: 'role-employee@example.com',
      password: 'pw-employee',
      role: 'employee',
      name: 'Employee',
    });
    await seedUser(h.sql, h.config, {
      email: 'role-driver@example.com',
      password: 'pw-driver',
      role: 'driver',
      name: 'Driver',
    });
    const app = makeGuardedApp();

    const admin = await app.inject({
      method: 'GET',
      url: '/test/admin-only',
      headers: { cookie: await loginCookie(app, 'role-admin@example.com', 'pw-admin') },
    });
    expect(admin.statusCode).toBe(200);
    expect(admin.json()).toEqual({ ok: true });

    const employee = await app.inject({
      method: 'GET',
      url: '/test/admin-only',
      headers: { cookie: await loginCookie(app, 'role-employee@example.com', 'pw-employee') },
    });
    expect(employee.statusCode).toBe(403);
    expect(employee.json()).toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const driver = await app.inject({
      method: 'GET',
      url: '/test/admin-only',
      headers: { cookie: await loginCookie(app, 'role-driver@example.com', 'pw-driver') },
    });
    expect(driver.statusCode).toBe(403);
    expect(driver.json()).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('requires authentication first', async () => {
    const app = makeGuardedApp();

    const response = await app.inject({ method: 'GET', url: '/test/admin-only' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });
});

describe('ownership check (TDD §8: un conductor solo ve y edita lo suyo)', () => {
  it('allows a driver to read their own trip and denies another driver (IDOR)', async () => {
    const mine = await createTripFixture('d1', 'driver-a@example.com', 'pw-a', 'driver');
    const other = await createTripFixture('d2', 'driver-b@example.com', 'pw-b', 'driver');
    const app = makeGuardedApp();

    const own = await app.inject({
      method: 'GET',
      url: `/test/trips/${mine.tripId}`,
      headers: { cookie: await loginCookie(app, 'driver-a@example.com', 'pw-a') },
    });
    expect(own.statusCode).toBe(200);
    expect(own.json()).toEqual({ ok: true });

    const stolen = await app.inject({
      method: 'GET',
      url: `/test/trips/${other.tripId}`,
      headers: { cookie: await loginCookie(app, 'driver-a@example.com', 'pw-a') },
    });
    expect(stolen.statusCode).toBe(403);
    expect(stolen.json()).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('lets an admin access any trip', async () => {
    const trip = await createTripFixture('d3', 'driver-c@example.com', 'pw-c', 'driver');
    await seedUser(h.sql, h.config, {
      email: 'admin-idor@example.com',
      password: 'pw-admin',
      role: 'admin',
      name: 'Admin',
    });
    const app = makeGuardedApp();

    const response = await app.inject({
      method: 'GET',
      url: `/test/trips/${trip.tripId}`,
      headers: { cookie: await loginCookie(app, 'admin-idor@example.com', 'pw-admin') },
    });

    expect(response.statusCode).toBe(200);
  });

  it('returns 404 for a trip that does not exist', async () => {
    await seedUser(h.sql, h.config, {
      email: 'driver-404@example.com',
      password: 'pw-404',
      role: 'driver',
      name: 'Driver 404',
    });
    const app = makeGuardedApp();

    const response = await app.inject({
      method: 'GET',
      url: `/test/trips/${randomUUID()}`,
      headers: { cookie: await loginCookie(app, 'driver-404@example.com', 'pw-404') },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

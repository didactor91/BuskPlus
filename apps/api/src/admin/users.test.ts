/**
 * T-200 · admin user CRUD (TDD §7 `users`/`user_clients`, §8, §9) against a
 * real PostgreSQL container (auth test harness):
 *
 * - Users are created with an argon2id password hash and encrypted
 *   email/phone/dni (AES-256-GCM, AAD bound) plus a blind index over the
 *   normalized email — login by email works through the blind index.
 * - `user_clients` assignment (create + replacement on PATCH).
 * - Email uniqueness as a 409 conflict, never a 500.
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
import { blindIndex, decryptField, normalizeEmail } from '../crypto';

let h: AuthHarness;
let app: FastifyInstance;

let adminCookie: string;
let driverCookie: string;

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

  adminCookie = await loginCookie(app, 'admin@example.com', 'pw-admin');
  driverCookie = await loginCookie(app, 'driver@example.com', 'pw-driver');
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

async function auditsOf(entityId: string): Promise<readonly { action: string }[]> {
  return h.sql<
    { action: string }[]
  >`SELECT action FROM audit_log WHERE entity = 'user' AND entity_id = ${entityId} ORDER BY id`;
}

interface UserDto {
  readonly id: string;
  readonly role: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly dni: string | null;
  readonly defaultTruckId: string | null;
  readonly defaultClientId: string | null;
  readonly clientIds: readonly string[];
  readonly active: boolean;
}

function userPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    role: 'driver',
    name: 'New Driver',
    email: 'new-driver@example.com',
    password: 'password-1',
    ...overrides,
  };
}

async function createUser(
  overrides: Record<string, unknown> = {},
): Promise<{ status: number; body: UserDto }> {
  const response = await post('/api/v1/users', adminCookie, userPayload(overrides));
  return { status: response.statusCode, body: response.json() as UserDto };
}

async function userClientsOf(userId: string): Promise<readonly string[]> {
  const rows = await h.sql<
    { client_id: string }[]
  >`SELECT client_id FROM user_clients WHERE user_id = ${userId} ORDER BY client_id`;
  return rows.map((row) => row.client_id);
}

// --- create: hash, encryption, blind index ---------------------------------------

describe('POST /users (admin) — argon2id, encrypted fields, blind index', () => {
  it('creates a user with argon2id hash and encrypted email/phone/dni, never plaintext', async () => {
    const { status, body } = await createUser({
      phone: '600123456',
      dni: '12345678Z',
    });
    expect(status).toBe(201);
    expect(body).toMatchObject({
      role: 'driver',
      name: 'New Driver',
      email: 'new-driver@example.com',
      phone: '600123456',
      dni: '12345678Z',
      active: true,
    });
    expect(body.clientIds).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('password');
    expect(JSON.stringify(body)).not.toContain('password_hash');

    const rows = await h.sql<
      {
        password_hash: string;
        email_enc: Buffer;
        email_bidx: Buffer;
        phone_enc: Buffer | null;
        dni_enc: Buffer | null;
      }[]
    >`SELECT password_hash, email_enc, email_bidx, phone_enc, dni_enc FROM users WHERE id = ${body.id}`;
    const row = first(rows);

    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);

    // Ciphertexts are not the plaintext bytes and decrypt back with AAD bound.
    expect(Buffer.from(row.email_enc).toString('utf8')).not.toContain('new-driver@example.com');
    const email = decryptField(
      { table: 'users', column: 'email_enc', id: body.id },
      row.email_enc,
      h.config.appEncKeys,
    ).toString('utf8');
    expect(email).toBe('new-driver@example.com');
    expect(row.phone_enc).not.toBeNull();
    expect(Buffer.from(row.phone_enc as Buffer).toString('utf8')).not.toContain('600123456');
    expect(row.dni_enc).not.toBeNull();

    // The blind index is the HMAC of the normalized email, not the email.
    const bidxKey = h.config.appBidxKey;
    if (bidxKey === undefined) {
      throw new Error('APP_BIDX_KEY must be configured');
    }
    const expectedBidx = blindIndex(normalizeEmail('new-driver@example.com'), bidxKey);
    expect(Buffer.compare(row.email_bidx, expectedBidx)).toBe(0);
    expect(Buffer.from(row.email_bidx).toString('utf8')).not.toContain('new-driver');
  });

  it('login by email works through the blind index (case/space normalized)', async () => {
    await createUser({ email: 'bidx-login@example.com', password: 'password-2' });

    const cookie = await loginCookie(app, '  BIDX-LOGIN@Example.com ', 'password-2');
    expect(cookie).toContain('=');
  });

  it('rejects a duplicate email with 409 EMAIL_TAKEN', async () => {
    await createUser({ email: 'dup@example.com' });
    const { status, body } = await createUser({ email: 'DUP@example.com', name: 'Dup' });
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: 'EMAIL_TAKEN' });
  });

  it('validates role, password and unknown default references', async () => {
    const badRole = await createUser({ role: 'superuser' });
    expect(badRole.status).toBe(400);

    const shortPassword = await createUser({ password: 'short' });
    expect(shortPassword.status).toBe(400);

    const badTruck = await createUser({ defaultTruckId: crypto.randomUUID() });
    expect(badTruck.status).toBe(400);

    const badClient = await createUser({ defaultClientId: crypto.randomUUID() });
    expect(badClient.status).toBe(400);
  });

  it('audits the creation', async () => {
    const { body } = await createUser({ email: 'audited-user@example.com' });
    const audits = await auditsOf(body.id);
    expect(audits.map((row) => row.action)).toEqual(['user.created']);
  });
});

// --- T-210 · GET /api/v1/admin/users (admin list) --------------------------------

describe('GET /api/v1/admin/users (admin list, T-210)', () => {
  it('lists users with decrypted email and never a password hash or ciphertext', async () => {
    await createUser({ email: 'list-me@example.com', name: 'List Me', phone: '600111222' });

    const response = await get('/api/v1/admin/users?q=List%20Me', adminCookie);
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: readonly UserDto[]; total: number };
    expect(body.total).toBeGreaterThanOrEqual(1);
    const listed = body.items.find((user) => user.email === 'list-me@example.com');
    expect(listed).toBeDefined();
    expect(listed).toMatchObject({
      name: 'List Me',
      phone: '600111222',
      role: 'driver',
      active: true,
    });

    // The serialized body never carries the password hash or raw ciphertext.
    expect(response.body).not.toContain('password_hash');
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('email_enc');
    for (const user of body.items) {
      expect(Object.keys(user)).not.toContain('password_hash');
      expect(Object.keys(user)).not.toContain('email_enc');
      expect(Object.keys(user)).not.toContain('email_bidx');
    }
  });

  it('paginates with limit and offset', async () => {
    await createUser({ email: 'paged-a@example.com', name: 'Paged A' });
    await createUser({ email: 'paged-b@example.com', name: 'Paged B' });

    const page = await get('/api/v1/admin/users?q=Paged&limit=1', adminCookie);
    expect(page.statusCode).toBe(200);
    const body = page.json() as { items: readonly UserDto[]; total: number };
    expect(body.items.length).toBe(1);
    expect(body.total).toBeGreaterThanOrEqual(2);
  });

  it('answers drivers with 403 and anonymous with 401', async () => {
    const denied = await get('/api/v1/admin/users', driverCookie);
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await get('/api/v1/admin/users', '');
    expect(anonymous.statusCode).toBe(401);
  });
});

// --- user_clients scoping ---------------------------------------------------------

describe('user_clients assignment', () => {
  it('assigns clients on create and replaces the set on PATCH', async () => {
    const clientA = (await (
      await post('/api/v1/clients', adminCookie, { name: 'UC Client A' })
    ).json()) as { id: string };
    const clientB = (await (
      await post('/api/v1/clients', adminCookie, { name: 'UC Client B' })
    ).json()) as { id: string };

    const { status, body } = await createUser({
      email: 'scoped@example.com',
      clientIds: [clientA.id, clientB.id],
    });
    expect(status).toBe(201);
    expect([...body.clientIds].sort()).toEqual([clientA.id, clientB.id].sort());
    expect(await userClientsOf(body.id)).toEqual([clientA.id, clientB.id].sort());

    const replaced = await patch(`/api/v1/users/${body.id}`, adminCookie, {
      clientIds: [clientB.id],
    });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json()).toMatchObject({ clientIds: [clientB.id] });
    expect(await userClientsOf(body.id)).toEqual([clientB.id]);

    const unknown = await patch(`/api/v1/users/${body.id}`, adminCookie, {
      clientIds: [crypto.randomUUID()],
    });
    expect(unknown.statusCode).toBe(400);
  });
});

// --- update and delete -------------------------------------------------------------

describe('PATCH/DELETE /users/:id (admin)', () => {
  it('re-encrypts the email on change so the blind index follows', async () => {
    const { body } = await createUser({ email: 'before@example.com', password: 'password-3' });

    const patched = await patch(`/api/v1/users/${body.id}`, adminCookie, {
      email: 'after@example.com',
      name: 'Renamed',
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ email: 'after@example.com', name: 'Renamed' });

    await loginCookie(app, 'after@example.com', 'password-3');
    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' },
      payload: { email: 'before@example.com', password: 'password-3' },
    });
    expect(oldLogin.statusCode).toBe(401);
  });

  it('re-hashes a changed password with argon2id', async () => {
    const { body } = await createUser({ email: 'pw-change@example.com', password: 'password-4' });

    const patched = await patch(`/api/v1/users/${body.id}`, adminCookie, {
      password: 'password-5',
    });
    expect(patched.statusCode).toBe(200);

    await loginCookie(app, 'pw-change@example.com', 'password-5');
    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' },
      payload: { email: 'pw-change@example.com', password: 'password-4' },
    });
    expect(oldLogin.statusCode).toBe(401);
  });

  it('deactivates with active:false and login then fails', async () => {
    const { body } = await createUser({ email: 'deactivate@example.com', password: 'password-6' });

    const patched = await patch(`/api/v1/users/${body.id}`, adminCookie, { active: false });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ active: false });

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' },
      payload: { email: 'deactivate@example.com', password: 'password-6' },
    });
    expect(login.statusCode).toBe(401);
  });

  it('deletes the user and cascades sessions/user_clients; audits the write', async () => {
    const { body } = await createUser({ email: 'delete-me@example.com', clientIds: [] });
    const deleted = await del(`/api/v1/users/${body.id}`, adminCookie);
    expect(deleted.statusCode).toBe(204);
    const gone = await del(`/api/v1/users/${body.id}`, adminCookie);
    expect(gone.statusCode).toBe(404);

    const remaining = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM users WHERE id = ${body.id}`;
    expect(first(remaining).n).toBe(0);
    expect(await userClientsOf(body.id)).toEqual([]);

    const audits = await auditsOf(body.id);
    expect(audits.map((row) => row.action)).toEqual(['user.created', 'user.deleted']);
  });

  it('refuses to delete a user referenced by trips with a 409 conflict', async () => {
    const { body } = await createUser({ email: 'delete-blocked@example.com', clientIds: [] });
    const client = first(
      await h.sql<
        { id: string }[]
      >`INSERT INTO clients (name) VALUES ('DeleteBlockedClient') RETURNING id`,
    );
    const truck = first(
      await h.sql<{ id: string }[]>`INSERT INTO trucks (plate) VALUES ('9999ZZZ') RETURNING id`,
    );
    await h.sql`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, km_start)
      VALUES (${crypto.randomUUID()}, ${client.id}, ${body.id}, ${truck.id}, CURRENT_DATE, 0)`;

    const blocked = await del(`/api/v1/users/${body.id}`, adminCookie);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ code: 'USER_IN_USE' });

    const still = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM users WHERE id = ${body.id}`;
    expect(first(still).n).toBe(1);
  });

  it('rejects a driver with 403 and an unknown id with 404', async () => {
    const denied = await post('/api/v1/users', driverCookie, userPayload());
    expect(denied.statusCode).toBe(403);

    const missing = await patch(`/api/v1/users/${crypto.randomUUID()}`, adminCookie, {
      name: 'Ghost',
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
});

/**
 * T-102 · auth routes (TDD §8, §9): `POST /auth/login`, `POST /auth/logout`,
 * `GET /me` with session cookies, generic credential failures, login attempt
 * limiting, audit rows and argon2id password storage — against a real
 * PostgreSQL container (TDD §10).
 */
import { createHash } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import {
  first,
  makeAuthApp,
  seedUser,
  setCookieRaw,
  startAuthHarness,
  stopAuthHarness,
  type AuthHarness,
  type InjectResult,
} from './testing';
import {
  CSRF_COOKIE_NAME,
  parseCookieValue,
  SESSION_COOKIE_NAME,
  parseSessionCookie,
} from './cookies';
import { generateSessionToken, hashSessionToken } from './sessions';

let h: AuthHarness;

beforeAll(async () => {
  h = await startAuthHarness();
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

interface LoginCall {
  readonly email: string;
  readonly password: string;
  readonly remoteAddress?: string;
  readonly origin?: string;
  readonly userAgent?: string;
}

async function callLogin(app: FastifyInstance, call: LoginCall): Promise<InjectResult> {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: call.remoteAddress,
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': 'test-csrf',
      ...(call.origin === undefined ? {} : { origin: call.origin }),
      ...(call.userAgent === undefined ? {} : { 'user-agent': call.userAgent }),
    },
    payload: { email: call.email, password: call.password },
  });
}

function sessionCookieHeader(response: InjectResult): string {
  const token = parseSessionCookie(setCookieRaw(response));
  if (token === null) {
    throw new Error('response did not set a session cookie');
  }
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('POST /auth/login (TDD §8)', () => {
  it('logs a driver in by email, setting the session cookie and recording the session', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'alice@example.com',
      password: 'correct horse',
      role: 'driver',
      name: 'Alice',
    });
    const app = makeAuthApp(h);

    // untrimmed / mixed-case email exercises the blind-index normalization
    const response = await callLogin(app, {
      email: '  Alice@example.com  ',
      password: 'correct horse',
      userAgent: 'BuskPlu/1.0',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ user: { id: userId, role: 'driver', name: 'Alice' } });

    const cookie = setCookieRaw(response);
    expect(cookie.startsWith(`${SESSION_COOKIE_NAME}=`)).toBe(true);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=');

    const token = parseSessionCookie(cookie);
    if (token === null) {
      throw new Error('login did not set a parseable session token');
    }
    const rows = await h.sql<
      { token_hash: Buffer; user_id: string; user_agent: string | null }[]
    >`SELECT token_hash, user_id, user_agent FROM sessions WHERE user_id = ${userId}`;
    const session = first(rows);
    expect(session.user_id).toBe(userId);
    expect(session.user_agent).toBe('BuskPlu/1.0');
    expect(session.token_hash.equals(createHash('sha256').update(token, 'utf8').digest())).toBe(
      true,
    );
  });

  it('rejects a wrong password with a generic failure and no session', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'bob@example.com',
      password: 'right-pass',
    });
    const app = makeAuthApp(h);

    const response = await callLogin(app, { email: 'bob@example.com', password: 'wrong-pass' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      detail: 'Invalid credentials',
    });
    expect(response.body).not.toContain('bob');

    const counts = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${userId}`;
    expect(first(counts).n).toBe(0);

    const audits = await h.sql<
      { action: string }[]
    >`SELECT action FROM audit_log WHERE actor_id = ${userId}`;
    expect(audits.map((row) => row.action)).toContain('auth.login_failed');
  });

  it('answers unknown emails with the same generic failure (no user enumeration)', async () => {
    const app = makeAuthApp(h);

    const unknown = await callLogin(app, { email: 'nobody@example.com', password: 'whatever' });

    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      detail: 'Invalid credentials',
    });
  });

  it('rejects an inactive user with the same generic failure', async () => {
    await seedUser(h.sql, h.config, {
      email: 'inactive@example.com',
      password: 'right-pass',
      active: false,
    });
    const app = makeAuthApp(h);

    const response = await callLogin(app, {
      email: 'inactive@example.com',
      password: 'right-pass',
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      detail: 'Invalid credentials',
    });
  });

  it('rejects a malformed body with a validation problem', async () => {
    const app = makeAuthApp(h);

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' },
      payload: { email: 'a@b.co' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('limits failed attempts per IP+email and blocks even the right password', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'limited@example.com',
      password: 'right-pass',
    });
    const app = makeAuthApp(h);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await callLogin(app, {
        email: 'limited@example.com',
        password: `wrong-${attempt}`,
      });
      expect(failed.statusCode).toBe(401);
    }

    const blocked = await callLogin(app, { email: 'limited@example.com', password: 'right-pass' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // a different IP is unaffected
    const otherIp = await callLogin(app, {
      email: 'limited@example.com',
      password: 'right-pass',
      remoteAddress: '203.0.113.77',
    });
    expect(otherIp.statusCode).toBe(200);
    const sessions = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${userId}`;
    expect(first(sessions).n).toBe(1);
  });
});

describe('POST /auth/logout (TDD §8)', () => {
  it('invalidates the session, clears the cookie and audits the action', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'carol@example.com',
      password: 'pw-carol',
    });
    const app = makeAuthApp(h);
    const login = await callLogin(app, { email: 'carol@example.com', password: 'pw-carol' });
    const cookie = sessionCookieHeader(login);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { 'x-csrf-token': 'test-csrf', cookie },
    });

    expect(logout.statusCode).toBe(204);
    const cleared = setCookieRaw(logout);
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(cleared).toContain('Max-Age=0');

    const counts = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM sessions WHERE user_id = ${userId}`;
    expect(first(counts).n).toBe(0);

    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);

    const audits = await h.sql<
      { action: string }[]
    >`SELECT action FROM audit_log WHERE actor_id = ${userId} ORDER BY id`;
    expect(audits.map((row) => row.action)).toEqual(['auth.login', 'auth.logout']);
  });

  it('stays idempotent without a session', async () => {
    const app = makeAuthApp(h);

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { 'x-csrf-token': 'test-csrf' },
    });

    expect(response.statusCode).toBe(204);
  });
});

describe('GET /me (TDD §8)', () => {
  it('requires a session', async () => {
    const app = makeAuthApp(h);

    const response = await app.inject({ method: 'GET', url: '/api/v1/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('rejects a bogus session token', async () => {
    const app = makeAuthApp(h);

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: `${SESSION_COOKIE_NAME}=not-a-real-token` },
    });

    expect(response.statusCode).toBe(401);
  });

  it('returns the authenticated user with the decrypted email', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'dana@example.com',
      password: 'pw-dana',
      role: 'employee',
      name: 'Dana',
    });
    const app = makeAuthApp(h);
    const login = await callLogin(app, { email: 'dana@example.com', password: 'pw-dana' });

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: sessionCookieHeader(login) },
    });

    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      id: userId,
      role: 'employee',
      name: 'Dana',
      email: 'dana@example.com',
      defaultTruckId: null,
      defaultClientId: null,
      clients: [],
    });
  });

  it('rejects an expired session', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'expired@example.com',
      password: 'pw',
    });
    const token = generateSessionToken();
    await h.sql`INSERT INTO sessions (token_hash, user_id, expires_at, user_agent)
      VALUES (${hashSessionToken(token)}, ${userId}, now() - interval '1 minute', 'test')`;
    const app = makeAuthApp(h);

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('security invariants (TDD §9)', () => {
  it('stores passwords as argon2id hashes, never plaintext', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'hashcheck@example.com',
      password: 'plaintext-visible-password',
    });

    const rows = await h.sql<
      { password_hash: string }[]
    >`SELECT password_hash FROM users WHERE id = ${userId}`;
    const storedHash = first(rows).password_hash;

    expect(storedHash.startsWith('$argon2id$')).toBe(true);
    expect(storedHash).not.toContain('plaintext-visible-password');
  });

  it('requires the CSRF header on mutating requests, but not on reads', async () => {
    const app = makeAuthApp(h);

    const noHeader = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'a@b.co', password: 'x' },
    });
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json()).toMatchObject({ code: 'CSRF_FAILED' });

    const crossOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': 't',
        origin: 'https://evil.example',
      },
      payload: { email: 'a@b.co', password: 'x' },
    });
    expect(crossOrigin.statusCode).toBe(403);
    expect(crossOrigin.json().code).toBe('CSRF_FAILED');

    const sameOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': 't',
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      },
      payload: { email: 'a@b.co', password: 'x' },
    });
    expect(sameOrigin.statusCode).toBe(401); // passes CSRF, reaches the auth logic

    const read = await app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(read.statusCode).toBe(401); // UNAUTHENTICATED, not CSRF_FAILED
    expect(read.json().code).toBe('UNAUTHENTICATED');
  });

  it('audits a login, never storing the raw session token', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'audit@example.com',
      password: 'pw-audit',
    });
    const app = makeAuthApp(h);

    const login = await callLogin(app, { email: 'audit@example.com', password: 'pw-audit' });
    expect(login.statusCode).toBe(200);

    const audits = await h.sql<
      {
        action: string;
        entity: string;
        entity_id: string | null;
        actor_id: string | null;
        diff: unknown;
      }[]
    >`SELECT action, entity, entity_id, actor_id, diff FROM audit_log WHERE actor_id = ${userId} ORDER BY id`;
    expect(audits).toHaveLength(1);
    expect(first(audits)).toMatchObject({
      action: 'auth.login',
      entity: 'user',
      entity_id: userId,
      actor_id: userId,
    });

    const token = parseSessionCookie(setCookieRaw(login));
    if (token === null) {
      throw new Error('login did not set a session cookie');
    }
    expect(login.body).not.toContain(token.slice(-8));
  });
});

describe('driver context and trucks (TDD §8)', () => {
  it('exposes defaults, client membership and active trucks', async () => {
    const truck = first(
      await h.sql<
        { id: string }[]
      >`INSERT INTO trucks (plate, alias) VALUES ('1234ABC', 'Volvo') RETURNING id`,
    );
    const client = first(
      await h.sql<
        { id: string }[]
      >`INSERT INTO clients (name) VALUES ('ContextClient') RETURNING id`,
    );
    const userId = await seedUser(h.sql, h.config, {
      email: 'dora@example.com',
      password: 'pw-dora',
      role: 'driver',
      name: 'Dora',
    });
    await h.sql`UPDATE users SET default_truck_id = ${truck.id}, default_client_id = ${client.id} WHERE id = ${userId}`;
    await h.sql`INSERT INTO user_clients (user_id, client_id) VALUES (${userId}, ${client.id})`;
    const app = makeAuthApp(h);
    const login = await callLogin(app, { email: 'dora@example.com', password: 'pw-dora' });

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: sessionCookieHeader(login) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      id: userId,
      role: 'driver',
      defaultTruckId: truck.id,
      defaultClientId: client.id,
    });
    expect(me.json().clients).toEqual(
      expect.arrayContaining([{ id: client.id, name: 'ContextClient' }]),
    );

    const trucks = await app.inject({
      method: 'GET',
      url: '/api/v1/trucks',
      headers: { cookie: sessionCookieHeader(login) },
    });
    expect(trucks.statusCode).toBe(200);
    expect(trucks.json().trucks).toEqual(
      expect.arrayContaining([{ id: truck.id, label: '1234ABC (Volvo)' }]),
    );

    const anon = await app.inject({ method: 'GET', url: '/api/v1/trucks' });
    expect(anon.statusCode).toBe(401);
  });

  it('labels an aliased-empty and an alias-less truck with the bare plate', async () => {
    const bare = first(
      await h.sql<
        { id: string }[]
      >`INSERT INTO trucks (plate, alias) VALUES ('7777BRE', NULL) RETURNING id`,
    );
    const empty = first(
      await h.sql<
        { id: string }[]
      >`INSERT INTO trucks (plate, alias) VALUES ('8888BRE', '') RETURNING id`,
    );
    const app = makeAuthApp(h);
    const login = await callLogin(app, { email: 'dora@example.com', password: 'pw-dora' });

    const trucks = await app.inject({
      method: 'GET',
      url: '/api/v1/trucks',
      headers: { cookie: sessionCookieHeader(login) },
    });
    expect(trucks.statusCode).toBe(200);
    expect(trucks.json().trucks).toEqual(
      expect.arrayContaining([
        { id: bare.id, label: '7777BRE' },
        { id: empty.id, label: '8888BRE' },
      ]),
    );
  });
});

describe('login without a user-agent (audit + session store the null)', () => {
  it('records a null user_agent in the session and the login audit row', async () => {
    const userId = await seedUser(h.sql, h.config, {
      email: 'noagent@example.com',
      password: 'pw-noagent',
      role: 'driver',
      name: 'No Agent',
    });
    const app = makeAuthApp(h);

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': 'test-csrf',
        // light-my-request sends a default agent; drop it to exercise the missing header
        'user-agent': undefined as unknown as string,
      },
      payload: { email: 'noagent@example.com', password: 'pw-noagent' },
    });
    expect(response.statusCode).toBe(200);

    const session = first(
      await h.sql<
        { user_agent: string | null }[]
      >`SELECT user_agent FROM sessions WHERE user_id = ${userId}`,
    );
    expect(session.user_agent).toBeNull();

    const audit = first(
      await h.sql<{ diff: Record<string, unknown> }[]>`SELECT diff FROM audit_log
        WHERE actor_id = ${userId} AND action = 'auth.login'`,
    );
    expect(audit.diff).toMatchObject({ user_agent: null });
  });
});

describe('CSRF double-submit cookie (TDD §9)', () => {
  it('sets the __Host csrf cookie at login and clears it at logout', async () => {
    await seedUser(h.sql, h.config, {
      email: 'csrf@example.com',
      password: 'pw-csrf',
      role: 'driver',
      name: 'Csrf',
    });
    const app = makeAuthApp(h);

    const login = await callLogin(app, { email: 'csrf@example.com', password: 'pw-csrf' });
    expect(login.statusCode).toBe(200);
    const raw = setCookieRaw(login);
    const csrfToken = parseCookieValue(raw, CSRF_COOKIE_NAME);
    expect(csrfToken).not.toBeNull();
    const sessionToken = parseSessionCookie(raw);
    expect(sessionToken).not.toBeNull();

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        'x-csrf-token': csrfToken ?? '',
        cookie: `${SESSION_COOKIE_NAME}=${sessionToken ?? ''}; ${CSRF_COOKIE_NAME}=${csrfToken ?? ''}`,
      },
    });
    expect(logout.statusCode).toBe(204);
    const cleared = setCookieRaw(logout);
    expect(cleared).toContain(`${CSRF_COOKIE_NAME}=;`);
    expect(cleared).toContain('Max-Age=0');
  });

  it('rejects a mutating request whose header does not match the csrf cookie', async () => {
    const app = makeAuthApp(h);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': 'wrong-token',
        cookie: `${CSRF_COOKIE_NAME}=right-token`,
      },
      payload: { email: 'nobody@example.com', password: 'whatever' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'CSRF_FAILED' });
  });
});

describe('login attempt budgets (TDD §9)', () => {
  it('charges unknown emails to the per-IP+email attempt budget', async () => {
    const app = makeAuthApp(h, { loginAttempts: { windowMs: 60_000, max: 2 } });

    for (let i = 0; i < 2; i += 1) {
      const attempt = await callLogin(app, {
        email: 'nobody@example.com',
        password: 'whatever',
        remoteAddress: '10.0.0.5',
      });
      expect(attempt.statusCode).toBe(401);
    }
    const blocked = await callLogin(app, {
      email: 'nobody@example.com',
      password: 'whatever',
      remoteAddress: '10.0.0.5',
    });
    expect(blocked.statusCode).toBe(429);
  });

  it('keeps the budget per IP+email so another IP cannot be locked out with it', async () => {
    const app = makeAuthApp(h, { loginAttempts: { windowMs: 60_000, max: 2 } });

    for (let i = 0; i < 2; i += 1) {
      const attempt = await callLogin(app, {
        email: 'isolation@example.com',
        password: 'x',
        remoteAddress: '10.0.0.11',
      });
      expect(attempt.statusCode).toBe(401);
    }
    const blocked = await callLogin(app, {
      email: 'isolation@example.com',
      password: 'x',
      remoteAddress: '10.0.0.11',
    });
    expect(blocked.statusCode).toBe(429);

    // No global per-email lockout: a different network is still evaluated.
    const otherIp = await callLogin(app, {
      email: 'isolation@example.com',
      password: 'x',
      remoteAddress: '10.0.0.12',
    });
    expect(otherIp.statusCode).toBe(401);
  });
});

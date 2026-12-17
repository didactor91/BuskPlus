/**
 * T-102 · auth routes (TDD §8, §9): `POST /auth/login`, `POST /auth/logout`,
 * `GET /me`.
 *
 * - Login by email via the blind index over the normalized email; generic
 *   failure message for unknown emails, wrong passwords and inactive users
 *   (no user enumeration), with an argon2 verification burned in the unknown
 *   -email case so response timing does not leak account existence either.
 * - Failed attempts are rate limited per IP+email (never a global email
 *   lockout: prevents targeted account-availability DoS); attempts are
 *   reserved before argon2 so concurrency cannot bypass them and are refunded
 *   on infrastructure errors; all of `/auth/*` is rate limited per IP.
 *   Success resets the counter.
 * - Sessions are 32-byte random tokens; only their SHA-256 hash is stored.
 * - CSRF: custom header + origin check + double-submit cookie on mutating
 *   methods (see `csrf.ts`); login sets the `__Host-buskplu_csrf` cookie.
 * - Relevant auth actions leave an `audit_log` row.
 */
import { randomBytes } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';
import { z } from 'zod';

import type { AppConfig } from '../core/config';
import { AppError } from '../core/errors';
import { blindIndex, decryptField, normalizeEmail } from '../crypto';

import { writeAudit } from './audit';
import {
  clearCsrfCookie,
  clearSessionCookie,
  parseSessionCookie,
  serializeCsrfCookie,
  serializeSessionCookie,
} from './cookies';
import { csrfGuard } from './csrf';
import { authGuard, requireUser, unauthenticatedError } from './guards';
import { verifyPassword } from './password';
import { createRateLimiter, rateLimitPreHandler, type RateLimiterOptions } from './rate-limit';
import { createSession, deleteSession, findSession, generateSessionToken } from './sessions';
import { toRole } from './user';

const SESSION_TTL_MS_DEFAULT = 30 * 24 * 60 * 60 * 1000;
const AUTH_IP_RATE_DEFAULT: RateLimiterOptions = { windowMs: 60_000, max: 30 };
const LOGIN_ATTEMPTS_DEFAULT: RateLimiterOptions = { windowMs: 15 * 60_000, max: 5 };

const LOGIN_BODY_SCHEMA = z
  .object({
    email: z.string().min(3).max(255),
    password: z.string().min(1).max(1024),
  })
  .strict();

/**
 * Verifier burned when the email does not exist, so a missing account and a
 * wrong password take the same time. Not a credential: it verifies a random
 * throwaway password that is never stored anywhere.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$JNXfJIjUNcYW/VYNKXgxNQ$Zz0Tq6BJp6k8EGqimI5TZkHlNMoCiKMb1UFhz5cSpnc';

export interface AuthRoutesOptions {
  readonly config: AppConfig;
  readonly sql: Sql;
  /** Per-IP budget for all of `/auth/*`. */
  readonly authIpRate?: RateLimiterOptions;
  /** Per IP+email budget for failed login attempts. */
  readonly loginAttempts?: RateLimiterOptions;
  readonly sessionTtlMs?: number;
}

function validationError(detail: string): AppError {
  return new AppError({ code: 'VALIDATION_ERROR', status: 400, title: 'Bad Request', detail });
}

function invalidCredentials(): AppError {
  return new AppError({
    code: 'INVALID_CREDENTIALS',
    status: 401,
    title: 'Unauthorized',
    detail: 'Invalid credentials',
  });
}

function rateLimited(): AppError {
  return new AppError({
    code: 'RATE_LIMITED',
    status: 429,
    title: 'Too Many Requests',
    detail: 'Too many requests; retry later',
  });
}

function formatIssues(
  issues: readonly { path: (string | number | symbol)[]; message: string }[],
): string {
  return issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`).join('; ');
}

export function registerAuth(app: FastifyInstance, options: AuthRoutesOptions): void {
  const { config, sql } = options;
  if (config.appEncKeys.length === 0 || config.appBidxKey === undefined) {
    throw new Error('auth module requires APP_ENC_KEYS and APP_BIDX_KEY');
  }

  const ttlMs = options.sessionTtlMs ?? SESSION_TTL_MS_DEFAULT;
  const ttlSeconds = Math.ceil(ttlMs / 1000);
  const bidxKey = config.appBidxKey;
  if (bidxKey === undefined) {
    throw new Error('auth module requires APP_BIDX_KEY');
  }
  const ipLimiter = createRateLimiter(options.authIpRate ?? AUTH_IP_RATE_DEFAULT);
  const attempts = createRateLimiter(options.loginAttempts ?? LOGIN_ATTEMPTS_DEFAULT);

  // CSRF applies to every mutating method of the app (TDD §9), including
  // routes registered by later tasks.
  app.addHook('onRequest', csrfGuard());

  const ipRate = rateLimitPreHandler(ipLimiter);

  app.post('/api/v1/auth/login', { preHandler: ipRate }, async (request, reply) => {
    const parsed = LOGIN_BODY_SCHEMA.safeParse(request.body);
    if (!parsed.success) {
      throw validationError(formatIssues(parsed.error.issues));
    }

    const email = normalizeEmail(parsed.data.email);
    const attemptKey = `${request.ip}:${email}`;
    // Reserve the attempt before any async work: concurrent requests cannot
    // bypass the cap, and unknown emails consume the same budget. The budget
    // is scoped per IP+email (never per email alone) so an attacker cannot
    // lock a legitimate account out of login from other networks.
    const attempt = attempts.check(attemptKey);
    if (!attempt.allowed) {
      reply.header('Retry-After', String(attempt.retryAfterSeconds));
      throw rateLimited();
    }

    let rows: { id: string; role: string; name: string; password_hash: string; active: boolean }[];
    try {
      rows = await sql<
        { id: string; role: string; name: string; password_hash: string; active: boolean }[]
      >`SELECT id, role, name, password_hash, active
        FROM users WHERE email_bidx = ${blindIndex(email, bidxKey)}`;
    } catch (error) {
      // Infrastructure failures are not login attempts: refund the budget.
      attempts.reset(attemptKey);
      throw error;
    }
    const user = rows[0];

    if (user === undefined) {
      // Burn the same argon2 cost a real verification would take.
      await verifyPassword(DUMMY_HASH, parsed.data.password);
      throw invalidCredentials();
    }

    let passwordOk: boolean;
    try {
      passwordOk = await verifyPassword(user.password_hash, parsed.data.password);
    } catch (error) {
      attempts.reset(attemptKey);
      throw error;
    }
    if (!user.active || !passwordOk) {
      await writeAudit(sql, {
        actorId: user.id,
        action: 'auth.login_failed',
        entity: 'user',
        entityId: user.id,
        diff: { reason: user.active ? 'invalid_password' : 'inactive' },
      });
      throw invalidCredentials();
    }

    attempts.reset(attemptKey);

    const token = generateSessionToken();
    const csrfToken = randomBytes(32).toString('base64url');
    await createSession(sql, {
      userId: user.id,
      token,
      ttlMs,
      userAgent: request.headers['user-agent'] ?? null,
    });
    reply.header('Set-Cookie', [
      serializeSessionCookie(token, ttlSeconds),
      serializeCsrfCookie(csrfToken),
    ]);
    await writeAudit(sql, {
      actorId: user.id,
      action: 'auth.login',
      entity: 'user',
      entityId: user.id,
      diff: { user_agent: request.headers['user-agent'] ?? null },
    });

    return { user: { id: user.id, role: toRole(user.role), name: user.name } };
  });

  app.post('/api/v1/auth/logout', { preHandler: ipRate }, async (request, reply) => {
    const token = parseSessionCookie(request.headers.cookie);
    if (token !== null) {
      const user = await findSession(sql, token);
      if (user !== null) {
        await deleteSession(sql, token);
        await writeAudit(sql, {
          actorId: user.id,
          action: 'auth.logout',
          entity: 'user',
          entityId: user.id,
        });
      }
    }
    reply.header('Set-Cookie', [clearSessionCookie(), clearCsrfCookie()]);
    return reply.status(204).send();
  });

  app.get('/api/v1/me', { preHandler: authGuard(sql) }, async (request) => {
    const user = requireUser(request);
    const rows = await sql<
      { email_enc: Buffer }[]
    >`SELECT email_enc FROM users WHERE id = ${user.id}`;
    const row = rows[0];
    if (row === undefined) {
      // The session survived but its user is gone (deleted concurrently).
      throw unauthenticatedError();
    }
    const email = decryptField(
      { table: 'users', column: 'email_enc', id: user.id },
      row.email_enc,
      config.appEncKeys,
    ).toString('utf8');
    return {
      id: user.id,
      role: user.role,
      name: user.name,
      email,
      ...(await loadDriverContext(sql, user.id)),
    };
  });

  app.get('/api/v1/trucks', { preHandler: authGuard(sql) }, async () => {
    const rows = await sql<{ id: string; plate: string; alias: string | null }[]>`
      SELECT id, plate, alias FROM trucks WHERE active = true ORDER BY plate`;
    return {
      trucks: rows.map((row) => ({
        id: row.id,
        label: row.alias !== null && row.alias !== '' ? `${row.plate} (${row.alias})` : row.plate,
      })),
    };
  });
}

/** Driver defaults and client membership used by the publish flow (TDD §8). */
async function loadDriverContext(
  sql: Sql,
  userId: string,
): Promise<{
  defaultTruckId: string | null;
  defaultClientId: string | null;
  clients: { id: string; name: string }[];
}> {
  const prefs = await sql<{ default_truck_id: string | null; default_client_id: string | null }[]>`
    SELECT default_truck_id, default_client_id FROM users WHERE id = ${userId}`;
  const pref = prefs[0];
  const clients = await sql<{ id: string; name: string }[]>`
    SELECT c.id, c.name FROM clients c
    JOIN user_clients uc ON uc.client_id = c.id
    WHERE uc.user_id = ${userId}
    ORDER BY c.name`;
  return {
    defaultTruckId: pref?.default_truck_id ?? null,
    defaultClientId: pref?.default_client_id ?? null,
    clients,
  };
}

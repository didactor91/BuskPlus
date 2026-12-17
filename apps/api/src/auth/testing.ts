/**
 * T-102 · test-only support for the auth module (TDD §10: API integration
 * tests against a real PostgreSQL container). Not exported from the module
 * index; imported by `apps/api/src/auth/*.test.ts` only.
 */
import { randomBytes, randomUUID } from 'node:crypto';

import pino from 'pino';
import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';

import { buildApp } from '../core/app';
import type { AppConfig } from '../core/config';
import { parseConfig } from '../core/config';
import { blindIndex, encryptField, normalizeEmail } from '../crypto';
import type { TestDatabase } from '../db/testdb';
import { startTestDatabase, stopTestDatabase } from '../db/testdb';
import { migrate } from '../db/migrate';

import { hashPassword } from './password';
import { SESSION_COOKIE_NAME, parseSessionCookie } from './cookies';
import type { AuthRoutesOptions } from './routes';
import type { Role } from './user';

export type InjectResult = Awaited<ReturnType<FastifyInstance['inject']>>;

export interface AuthHarness {
  readonly config: AppConfig;
  readonly db: TestDatabase;
  readonly sql: Sql;
}

export async function startAuthHarness(): Promise<AuthHarness> {
  const db = await startTestDatabase();
  await migrate(db.sql);
  return { config: authTestConfig(), db, sql: db.sql };
}

export async function stopAuthHarness(harness: AuthHarness | undefined): Promise<void> {
  if (harness === undefined) {
    return;
  }
  await stopTestDatabase(harness.db);
}

/** Validated config with fresh random keys, as production would receive them. */
export function authTestConfig(): AppConfig {
  return parseConfig({
    PORT: '3000',
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    APP_ENC_KEYS: `1:${randomBytes(32).toString('base64')}`,
    APP_BIDX_KEY: randomBytes(32).toString('base64'),
  });
}

const SILENT_LOGGER = pino({ level: 'silent' });

export function makeAuthApp(
  harness: AuthHarness,
  overrides?: Partial<AuthRoutesOptions>,
): FastifyInstance {
  return buildApp(harness.config, {
    logger: SILENT_LOGGER,
    sql: harness.sql,
    auth: overrides,
  });
}

export interface SeedUserOptions {
  readonly email: string;
  readonly password: string;
  readonly role?: Role;
  readonly name?: string;
  readonly active?: boolean;
}

/** Inserts a user exactly as the auth module would: encrypted email, blind index and argon2id hash. */
export async function seedUser(
  sql: Sql,
  config: AppConfig,
  options: SeedUserOptions,
): Promise<string> {
  const { email, password } = options;
  const role: Role = options.role ?? 'driver';
  const name = options.name ?? 'Test User';
  const active = options.active ?? true;

  const bidxKey = config.appBidxKey;
  if (bidxKey === undefined) {
    throw new Error('authTestConfig must set APP_BIDX_KEY');
  }

  const id = randomUUID();
  const emailEnc = encryptField(
    { table: 'users', column: 'email_enc', id },
    email,
    config.appEncKeys,
  );
  const emailBidx = blindIndex(normalizeEmail(email), bidxKey);
  const passwordHash = await hashPassword(password);

  const rows = await sql<
    { id: string }[]
  >`INSERT INTO users (id, role, name, email_enc, email_bidx, password_hash, active)
    VALUES (${id}, ${role}, ${name}, ${emailEnc}, ${emailBidx}, ${passwordHash}, ${active})
    RETURNING id`;
  const inserted = rows[0];
  if (inserted === undefined) {
    throw new Error('seedUser: insert returned no row');
  }
  return inserted.id;
}

/** Logs in and returns the `Cookie` header value carrying the session. */
export async function loginCookie(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf' },
    payload: { email, password },
  });
  if (response.statusCode !== 200) {
    throw new Error(`login failed: ${response.statusCode} ${response.body}`);
  }
  const token = parseSessionCookie(setCookieRaw(response));
  if (token === null) {
    throw new Error('login did not set a session cookie');
  }
  return `${SESSION_COOKIE_NAME}=${token}`;
}

export function setCookieRaw(response: InjectResult): string {
  const value = response.headers['set-cookie'];
  return Array.isArray(value) ? value.join('; ') : String(value);
}

/** Like `rows[0]` but fails the test instead of returning `undefined`. */
export function first<T extends object>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one row, got none');
  }
  return row;
}

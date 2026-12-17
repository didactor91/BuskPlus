/**
 * T-102 · session store (TDD §7 `sessions`, §9: random 32-byte token, only its
 * SHA-256 hash is stored, with `expires_at` and `user_agent`).
 */
import { createHash, randomBytes } from 'node:crypto';

import type { Sql } from 'postgres';

import { toRole, type AuthUser } from './user';

/** The raw token returned to the client; only `hashSessionToken(token)` is stored. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export interface CreateSessionInput {
  readonly userId: string;
  readonly token: string;
  readonly ttlMs: number;
  readonly userAgent?: string | null;
}

/** Inserts the session (hash only) and returns its expiry. */
export async function createSession(sql: Sql, input: CreateSessionInput): Promise<Date> {
  // Opportunistic cleanup of expired rows (parameterless static SQL).
  await sql`DELETE FROM sessions WHERE expires_at < now()`;

  const expiresAt = new Date(Date.now() + input.ttlMs);
  const inserted = await sql<
    { expires_at: Date }[]
  >`INSERT INTO sessions (token_hash, user_id, expires_at, user_agent)
    VALUES (${hashSessionToken(input.token)}, ${input.userId}, ${expiresAt}, ${input.userAgent ?? null})
    RETURNING expires_at`;
  const row = inserted[0];
  if (row === undefined) {
    throw new Error('createSession: insert returned no row');
  }
  return new Date(row.expires_at);
}

/**
 * Loads the user of a valid session, or `null` when the token is unknown,
 * the session expired or the user is inactive. SQL is always parameterised.
 */
export async function findSession(sql: Sql, token: string): Promise<AuthUser | null> {
  const rows = await sql<{ id: string; role: string; name: string }[]>`SELECT u.id, u.role, u.name
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hashSessionToken(token)} AND s.expires_at > now() AND u.active`;
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  return { id: row.id, role: toRole(row.role), name: row.name };
}

/** Deletes a session by token; returns whether a row was removed. */
export async function deleteSession(sql: Sql, token: string): Promise<boolean> {
  const rows = await sql<{ user_id: string }[]>`DELETE FROM sessions
    WHERE token_hash = ${hashSessionToken(token)} RETURNING user_id`;
  return rows.length > 0;
}

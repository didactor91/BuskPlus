/**
 * T-102 · audit writer (TDD §7 `audit_log`, §8: "todas las escrituras
 * relevantes dejan fila en `audit_log`"). Reusable by later tasks.
 *
 * The `diff` is passed to postgres.js as the JS value itself (not
 * pre-`JSON.stringify`'d): the driver serializes parameters typed `jsonb`
 * itself, so pre-stringifying produced a *double-encoded* `jsonb` — a JSON
 * string containing the serialized diff instead of the diff object. Passing
 * the value directly stores the proper `jsonb` document.
 */
import type { Sql, TransactionSql } from 'postgres';

export interface AuditEntry {
  /** Actor when known (the user performing the action); `null` for anonymous events. */
  readonly actorId?: string | null;
  /** Stable action code, e.g. `auth.login`, `store.created`. */
  readonly action: string;
  /** Entity kind the action applies to, e.g. `user`, `trip`. */
  readonly entity: string;
  readonly entityId?: string | null;
  /** JSON-serializable change description (stored as `jsonb`). */
  readonly diff?: unknown;
}

export async function writeAudit(sql: Sql | TransactionSql, entry: AuditEntry): Promise<void> {
  // `sql.json` serializes with the driver's jsonb serializer, so the column
  // stores the diff object itself (never a double-encoded JSON string).
  const diff = entry.diff === undefined ? null : sql.json(entry.diff);
  await sql`INSERT INTO audit_log (actor_id, action, entity, entity_id, diff)
    VALUES (${entry.actorId ?? null}, ${entry.action}, ${entry.entity}, ${entry.entityId ?? null}, ${diff}::jsonb)`;
}

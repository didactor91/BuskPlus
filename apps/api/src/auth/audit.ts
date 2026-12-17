/**
 * T-102 · audit writer (TDD §7 `audit_log`, §8: "todas las escrituras
 * relevantes dejan fila en `audit_log`"). Reusable by later tasks.
 */
import type { Sql } from 'postgres';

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

export async function writeAudit(sql: Sql, entry: AuditEntry): Promise<void> {
  const diff = entry.diff === undefined ? null : JSON.stringify(entry.diff);
  await sql`INSERT INTO audit_log (actor_id, action, entity, entity_id, diff)
    VALUES (${entry.actorId ?? null}, ${entry.action}, ${entry.entity}, ${entry.entityId ?? null}, ${diff}::jsonb)`;
}

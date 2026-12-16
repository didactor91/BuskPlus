/**
 * Database readiness check (TDD §11): exported so the readiness registry in
 * `core` (T-101) can register it. Resolves when PostgreSQL is reachable and
 * the numbered migrations have been applied; otherwise it throws and the
 * registry reports the service as unavailable.
 */
import type { Sql } from 'postgres';

export async function dbReadinessCheck(sql: Sql): Promise<void> {
  await sql`SELECT 1`;
  const rows = await sql`SELECT to_regclass('public.schema_migrations') IS NOT NULL AS ready`;
  const ready = rows[0]?.ready;
  if (ready !== true) {
    throw new Error('database is reachable but migrations are not applied');
  }
}

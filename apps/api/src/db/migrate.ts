/**
 * Migration runner (TDD §6): numbered SQL migrations executed at deploy,
 * in filename order and idempotently. Applied names are recorded in
 * `schema_migrations`; each migration runs inside a transaction so a
 * failing migration never leaves a partial schema.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Sql } from 'postgres';

export interface MigrationOptions {
  /** Directory holding the numbered `NNNN_name.sql` files (default `apps/api/migrations`). */
  readonly dir?: string;
}

export interface MigrationRunResult {
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
}

const MIGRATION_FILE_PATTERN = /^\d{4}_[a-z0-9_-]+\.sql$/u;

export function defaultMigrationsDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
}

export async function migrate(
  sql: Sql,
  options: MigrationOptions = {},
): Promise<MigrationRunResult> {
  const dir = options.dir ?? defaultMigrationsDir();

  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`;
  const appliedRows = await sql<{ name: string }[]>`SELECT name FROM schema_migrations`;
  const applied = new Set(appliedRows.map((row) => row.name));

  const files = (await readdir(dir)).filter((name) => MIGRATION_FILE_PATTERN.test(name)).sort();
  const appliedNow: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    if (applied.has(file)) {
      skipped.push(file);
      continue;
    }
    const statements = await readFile(path.join(dir, file), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(statements);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    appliedNow.push(file);
  }

  return { applied: appliedNow, skipped };
}

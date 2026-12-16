/**
 * Container migration/seed entry (T-030 · TDD §11): runs the numbered SQL
 * migrations and, when RUN_SEEDS=1 (default), the idempotent seeds, before
 * the API starts. Lives in infra/ and is copied into `apps/api/src` only at
 * image build time, because `index.ts` exposes no CLI and both
 * `migrate()` and `seed()` resolve their default directories from
 * `import.meta.url`, which is wrong once bundled — so the container passes
 * both directories explicitly (APP_MIGRATIONS_DIR / APP_SEEDS_DIR).
 */
import postgres from 'postgres';

import { migrate } from './db/migrate';
import { seed } from './db/seed';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('migrate: DATABASE_URL is required');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });
try {
  const run = await migrate(sql, {
    dir: process.env.APP_MIGRATIONS_DIR ?? 'migrations',
  });
  console.log(
    JSON.stringify({ msg: 'migrate: done', applied: run.applied, skipped: run.skipped }),
  );
  if ((process.env.RUN_SEEDS ?? '1') === '1') {
    const result = await seed(sql, { dir: process.env.APP_SEEDS_DIR ?? 'seeds' });
    console.log(JSON.stringify({ msg: 'seed: done', ...result }));
  }
} catch (error) {
  console.error(`migrate: failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
} finally {
  await sql.end({ timeout: 5 });
}

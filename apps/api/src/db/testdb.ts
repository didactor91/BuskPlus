/**
 * Test-only helper (TDD §10): starts a fresh PostgreSQL 16 container with
 * Testcontainers and hands out a `postgres.js` connection. Each test file
 * gets its own throwaway database, so tests never share state.
 */
import postgres from 'postgres';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

export interface TestDatabase {
  readonly container: StartedTestContainer;
  readonly sql: postgres.Sql;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({
      POSTGRES_USER: 'buskplu',
      POSTGRES_PASSWORD: 'buskplu',
      POSTGRES_DB: 'buskplu_test',
    })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/i, 2))
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const sql = postgres(`postgres://buskplu:buskplu@${host}:${port}/buskplu_test`, {
    max: 5,
    connect_timeout: 15,
  });
  await sql`SELECT 1`;

  return { container, sql };
}

export async function stopTestDatabase(db: TestDatabase): Promise<void> {
  await db.sql.end({ timeout: 1 });
  await db.container.stop();
}

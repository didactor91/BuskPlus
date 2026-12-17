/**
 * Test-only helper (TDD §10): each test file gets its own throwaway PostgreSQL
 * 16 database, so tests never share state. When `TEST_DATABASE_URL` is set
 * (CI PostgreSQL service) a fresh database is created and dropped on that
 * server; otherwise a Testcontainers container is started per test file.
 */
import { randomBytes } from 'node:crypto';

import postgres from 'postgres';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

interface DatabaseHandle {
  readonly sql: postgres.Sql;
}

export interface ContainerTestDatabase extends DatabaseHandle {
  readonly kind: 'container';
  readonly container: StartedTestContainer;
}

export interface ServiceTestDatabase extends DatabaseHandle {
  readonly kind: 'service';
  readonly adminSql: postgres.Sql;
  readonly databaseName: string;
}

export type TestDatabase = ContainerTestDatabase | ServiceTestDatabase;

export async function startTestDatabase(): Promise<TestDatabase> {
  const baseUrl = process.env.TEST_DATABASE_URL;
  if (baseUrl !== undefined && baseUrl !== '') {
    return startServiceDatabase(baseUrl);
  }
  return startContainerDatabase();
}

async function startContainerDatabase(): Promise<ContainerTestDatabase> {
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

  return { kind: 'container', container, sql };
}

async function startServiceDatabase(baseUrl: string): Promise<ServiceTestDatabase> {
  const adminSql = postgres(baseUrl, { max: 1, connect_timeout: 15 });
  const databaseName = `buskplu_test_${randomBytes(6).toString('hex')}`;
  await adminSql.unsafe(`CREATE DATABASE "${databaseName}"`);

  try {
    const url = new URL(baseUrl);
    url.pathname = `/${databaseName}`;
    const sql = postgres(url.toString(), { max: 5, connect_timeout: 15 });
    await sql`SELECT 1`;
    return { kind: 'service', adminSql, databaseName, sql };
  } catch (error) {
    await adminSql.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await adminSql.end({ timeout: 1 });
    throw error;
  }
}

export async function stopTestDatabase(db: TestDatabase | undefined): Promise<void> {
  if (db === undefined) {
    return;
  }
  await db.sql.end({ timeout: 1 });
  if (db.kind === 'container') {
    await db.container.stop();
    return;
  }
  await db.adminSql.unsafe(`DROP DATABASE IF EXISTS "${db.databaseName}" WITH (FORCE)`);
  await db.adminSql.end({ timeout: 1 });
}

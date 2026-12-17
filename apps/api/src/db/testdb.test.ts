/**
 * Test database modes (TDD §10): when CI provides a PostgreSQL service via
 * `TEST_DATABASE_URL`, each test file gets its own isolated database on that
 * server instead of pulling a container image per file. Teardown must also
 * tolerate a failed start so it never masks the original error.
 */
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { stopAuthHarness } from '../auth/testing';
import { startTestDatabase, stopTestDatabase, type TestDatabase } from './testdb';

describe('test database teardown', () => {
  it('ignores a database that never started', async () => {
    await expect(stopTestDatabase(undefined)).resolves.toBeUndefined();
  });

  it('ignores an auth harness that never started', async () => {
    await expect(stopAuthHarness(undefined)).resolves.toBeUndefined();
  });
});

describe('TEST_DATABASE_URL service mode', () => {
  let serviceBaseUrl: string | undefined;
  let container: TestDatabase | undefined;
  let previous: string | undefined;

  beforeAll(async () => {
    previous = process.env.TEST_DATABASE_URL;
    if (previous !== undefined && previous !== '') {
      serviceBaseUrl = previous;
      return;
    }
    delete process.env.TEST_DATABASE_URL;
    container = await startTestDatabase();
    if (container.kind !== 'container') {
      throw new Error('expected container mode while TEST_DATABASE_URL is unset');
    }
    serviceBaseUrl = `postgres://buskplu:buskplu@${container.container.getHost()}:${container.container.getMappedPort(5432)}/buskplu_test`;
  }, 120_000);

  afterAll(async () => {
    if (previous === undefined) {
      delete process.env.TEST_DATABASE_URL;
    } else {
      process.env.TEST_DATABASE_URL = previous;
    }
    await stopTestDatabase(container);
  });

  it('creates an isolated database and drops it on stop', async () => {
    if (serviceBaseUrl === undefined) {
      throw new Error('missing service base url');
    }
    process.env.TEST_DATABASE_URL = serviceBaseUrl;

    const isolated = await startTestDatabase();
    expect(isolated.kind).toBe('service');

    const rows = await isolated.sql<{ current: string }[]>`SELECT current_database() AS current`;
    const name = rows[0]?.current ?? '';
    expect(name).toMatch(/^buskplu_test_[0-9a-f]+$/);

    const admin = postgres(serviceBaseUrl, { max: 1, connect_timeout: 15 });
    try {
      await stopTestDatabase(isolated);
      const remaining = await admin<
        { datname: string }[]
      >`SELECT datname FROM pg_database WHERE datname = ${name}`;
      expect(remaining).toHaveLength(0);
    } finally {
      await admin.end({ timeout: 1 });
    }
  }, 120_000);
});

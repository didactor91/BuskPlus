/**
 * T-100 · migrations (TDD §7): applied on a clean PostgreSQL 16 database,
 * idempotent, and every schema invariant (enums, checks, unique indexes and
 * closed-trip immutability) verified against the real engine.
 */
import { randomUUID } from 'node:crypto';

import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { dbReadinessCheck } from './readiness';
import { migrate } from './migrate';
import { startTestDatabase, stopTestDatabase, type TestDatabase } from './testdb';

let db: TestDatabase;

beforeAll(async () => {
  db = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await stopTestDatabase(db);
});

function first<T extends object>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one row, got none');
  }
  return row;
}

const TABLES = [
  'clients',
  'trucks',
  'users',
  'user_clients',
  'sessions',
  'facilities',
  'docks',
  'stores',
  'plan_templates',
  'plan_trips',
  'plan_stops',
  'trips',
  'trip_stops',
  'trip_stop_docks',
  'refuels',
  'audit_log',
] as const;

const sql = () => db.sql;

async function createClient(name: string): Promise<string> {
  const rows = await sql()`INSERT INTO clients (name) VALUES (${name}) RETURNING id`;
  return first(rows).id;
}

interface DriverFixture {
  readonly clientId: string;
  readonly truckId: string;
  readonly userId: string;
}

async function createDriverFixture(suffix: string): Promise<DriverFixture> {
  const clientId = await createClient(`client-${suffix}`);
  const trucks = await sql()`INSERT INTO trucks (plate) VALUES (${`P-${suffix}`}) RETURNING id`;
  const users = await sql()`INSERT INTO users (role, name, email_enc, email_bidx, password_hash)
    VALUES ('driver', ${`driver-${suffix}`}, ${Buffer.from(`e-${suffix}`)}, ${Buffer.from(`b-${suffix}`)}, 'hash')
    RETURNING id`;
  return { clientId, truckId: first(trucks).id, userId: first(users).id };
}

async function openTrip(fixture: DriverFixture, kmStart = 1000): Promise<string> {
  const rows =
    await sql()`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, km_start)
    VALUES (${randomUUID()}, ${fixture.clientId}, ${fixture.userId}, ${fixture.truckId}, '2026-01-15', ${kmStart})
    RETURNING id`;
  return first(rows).id;
}

async function closeTrip(tripId: string, kmEnd: number): Promise<void> {
  await sql()`UPDATE trips SET status = 'closed', km_end = ${kmEnd}, closed_at = now() WHERE id = ${tripId}`;
}

async function createTestStore(suffix: string): Promise<{ clientId: string; storeId: string }> {
  const clientId = await createClient(`stores-${suffix}`);
  const rows = await sql()`INSERT INTO stores (client_id, shop_code, name)
    VALUES (${clientId}, ${`S${suffix}`}, 'test store') RETURNING id`;
  return { clientId, storeId: first(rows).id };
}

describe('migrate (TDD §6, §7)', () => {
  it('fails readiness before migrations are applied', async () => {
    await expect(dbReadinessCheck(sql())).rejects.toThrow(/migrations are not applied/u);
  });

  it('applies every migration on a clean database', async () => {
    const result = await migrate(sql());

    expect(result.applied.length).toBeGreaterThan(0);
    expect(result.skipped).toEqual([]);
  });

  it('is idempotent on a second run', async () => {
    const first = await migrate(sql());
    const second = await migrate(sql());

    expect(second.applied).toEqual([]);
    expect([...first.applied, ...first.skipped].sort()).toEqual(second.skipped);
  });

  it('records applied migrations in schema_migrations', async () => {
    const rows = await sql()`SELECT name FROM schema_migrations ORDER BY name`;

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.name).toMatch(/^\d{4}_[a-z0-9_-]+\.sql$/u);
    }
  });

  it('creates the three enum types with their values', async () => {
    const roles = await sql()`SELECT unnest(enum_range(NULL::role)) AS value`;
    expect(roles.map((r) => r.value)).toEqual(['admin', 'employee', 'driver']);

    const kinds = await sql()`SELECT unnest(enum_range(NULL::trip_kind)) AS value`;
    expect(kinds.map((r) => r.value)).toEqual(['ruta', 'neveras', 'carros']);

    const statuses = await sql()`SELECT unnest(enum_range(NULL::trip_status)) AS value`;
    expect(statuses.map((r) => r.value)).toEqual(['open', 'closed']);
  });

  it('creates every TDD §7 table', async () => {
    for (const table of TABLES) {
      const rows = await sql()`SELECT to_regclass(${`public.${table}`}) IS NOT NULL AS present`;
      expect(first(rows).present, `table ${table}`).toBe(true);
    }
  });

  it('creates the unique partial index and the four listed indexes', async () => {
    const rows =
      await sql()`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`;
    const byName = new Map(rows.map((row) => [row.indexname, row.indexdef]));

    const openTripIndex = byName.get('one_open_trip_per_driver');
    expect(openTripIndex).toBeDefined();
    expect(openTripIndex).toContain('CREATE UNIQUE INDEX');
    expect(openTripIndex).toContain("WHERE (status = 'open'::trip_status)");

    expect(byName.get('trips_driver_date_idx')).toContain('(driver_id, trip_date)');
    expect(byName.get('trip_stops_trip_position_idx')).toContain('(trip_id, "position")');
    expect(byName.get('stores_client_name_lower_idx')).toContain('lower(name)');
    expect(byName.get('refuels_truck_date_idx')).toContain('(truck_id, refuel_date)');
  });
});

describe('column defaults (TDD §7)', () => {
  it('applies trips and stores defaults', async () => {
    const fixture = await createDriverFixture('defaults');
    const tripId = await openTrip(fixture);
    const trip = first(await sql()`SELECT kind, status, version FROM trips WHERE id = ${tripId}`);
    expect(trip.kind).toBe('ruta');
    expect(trip.status).toBe('open');
    expect(trip.version).toBe(1);

    const storeId = await createTestStore('defaults');
    const store = first(
      await sql()`SELECT has_wifi, active FROM stores WHERE id = ${storeId.storeId}`,
    );
    expect(store.has_wifi).toBe(false);
    expect(store.active).toBe(true);
  });
});

describe('enum rejection', () => {
  it('rejects unknown role values', async () => {
    await expect(
      sql()`INSERT INTO users (role, name, email_enc, email_bidx, password_hash)
        VALUES ('boss', 'x', ${Buffer.from('x')}, ${Buffer.from('x')}, 'h')`,
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it('rejects unknown trip_kind values', async () => {
    const fixture = await createDriverFixture('kind-enum');
    await expect(
      sql()`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, kind)
        VALUES (${randomUUID()}, ${fixture.clientId}, ${fixture.userId}, ${fixture.truckId}, '2026-01-15', 'siesta')`,
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it('rejects unknown trip_status values', async () => {
    const fixture = await createDriverFixture('status-enum');
    await expect(
      sql()`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, status)
        VALUES (${randomUUID()}, ${fixture.clientId}, ${fixture.userId}, ${fixture.truckId}, '2026-01-15', 'done')`,
    ).rejects.toMatchObject({ code: '22P02' });
  });

  it('accepts every enum value of role, trip_kind and trip_status', async () => {
    for (const role of ['admin', 'employee', 'driver'] as const) {
      await sql()`INSERT INTO users (role, name, email_enc, email_bidx, password_hash)
        VALUES (${role}, ${role}, ${Buffer.from(`e-${role}`)}, ${Buffer.from(`b-${role}`)}, 'h')`;
    }
    for (const kind of ['ruta', 'neveras', 'carros'] as const) {
      const fixture = await createDriverFixture(`kind-${kind}`);
      await sql()`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, kind, km_start)
        VALUES (${randomUUID()}, ${fixture.clientId}, ${fixture.userId}, ${fixture.truckId}, '2026-01-15', ${kind}, 1000)`;
    }
    for (const status of ['open', 'closed'] as const) {
      const fixture = await createDriverFixture(`status-${status}`);
      const tripId = await openTrip(fixture);
      if (status === 'closed') {
        await closeTrip(tripId, 1500);
      }
      const rows = await sql()`SELECT status FROM trips WHERE id = ${tripId}`;
      expect(first(rows).status).toBe(status);
    }
  });
});

describe('stores unique constraint (client_id, shop_code)', () => {
  it('rejects a duplicated shop_code within one client', async () => {
    const clientId = await createClient('store-dup');
    await sql()`INSERT INTO stores (client_id, shop_code, name) VALUES (${clientId}, '99', 'first')`;
    await expect(
      sql()`INSERT INTO stores (client_id, shop_code, name) VALUES (${clientId}, '99', 'second')`,
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('allows the same shop_code for different clients', async () => {
    const a = await createClient('store-dup-a');
    const b = await createClient('store-dup-b');
    await sql()`INSERT INTO stores (client_id, shop_code, name) VALUES (${a}, '98', 'a')`;
    await expect(
      sql()`INSERT INTO stores (client_id, shop_code, name) VALUES (${b}, '98', 'b')`,
    ).resolves.toBeDefined();
  });
});

describe('one open trip per driver (unique partial index)', () => {
  it('rejects a second open trip for the same driver', async () => {
    const fixture = await createDriverFixture('one-open');
    await openTrip(fixture);
    await expect(openTrip(fixture)).rejects.toMatchObject({ code: '23505' });
  });

  it('allows a new open trip after the previous one is closed', async () => {
    const fixture = await createDriverFixture('reopen');
    const firstTrip = await openTrip(fixture);
    await closeTrip(firstTrip, 1200);
    await expect(openTrip(fixture)).resolves.toBeDefined();
  });

  it('allows open trips for different drivers', async () => {
    const a = await createDriverFixture('open-a');
    const b = await createDriverFixture('open-b');
    await openTrip(a);
    await expect(openTrip(b)).resolves.toBeDefined();
  });
});

describe('trips CHECK constraints (TDD §7)', () => {
  it('rejects km_end < km_start when closing', async () => {
    const fixture = await createDriverFixture('km-low');
    const tripId = await openTrip(fixture, 1000);
    await expect(
      sql()`UPDATE trips SET status = 'closed', km_end = 500, closed_at = now() WHERE id = ${tripId}`,
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('accepts km_end >= km_start when closing', async () => {
    const fixture = await createDriverFixture('km-ok');
    const tripId = await openTrip(fixture, 1000);
    await expect(closeTrip(tripId, 2500)).resolves.toBeUndefined();
  });

  it('rejects km_end on an open trip', async () => {
    const fixture = await createDriverFixture('km-open-end');
    const tripId = await openTrip(fixture, 1000);
    await expect(sql()`UPDATE trips SET km_end = 1500 WHERE id = ${tripId}`).rejects.toMatchObject({
      code: '23514',
    });
  });

  it('rejects closing without km_end', async () => {
    const fixture = await createDriverFixture('km-close-null');
    const tripId = await openTrip(fixture, 1000);
    await expect(
      sql()`UPDATE trips SET status = 'closed', closed_at = now() WHERE id = ${tripId}`,
    ).rejects.toMatchObject({ code: '23514' });
  });
});

describe('closed-trip immutability (TDD §7)', () => {
  it('rejects UPDATE of a closed trip and leaves the row unchanged', async () => {
    const fixture = await createDriverFixture('immutable-update');
    const tripId = await openTrip(fixture, 1000);
    await closeTrip(tripId, 2500);

    await expect(sql()`UPDATE trips SET km_end = 2600 WHERE id = ${tripId}`).rejects.toThrow(
      /closed trips are immutable/u,
    );

    const rows = await sql()`SELECT km_end, status FROM trips WHERE id = ${tripId}`;
    expect(first(rows).km_end).toBe(2500);
    expect(first(rows).status).toBe('closed');
  });

  it('rejects DELETE of a closed trip', async () => {
    const fixture = await createDriverFixture('immutable-delete');
    const tripId = await openTrip(fixture);
    await closeTrip(tripId, 1100);

    await expect(sql()`DELETE FROM trips WHERE id = ${tripId}`).rejects.toThrow(
      /closed trips are immutable/u,
    );
  });

  it('rejects inserting, updating and deleting stops of a closed trip', async () => {
    const { storeId } = await createTestStore('immutable-stops');
    const fixture = await createDriverFixture('immutable-stops-driver');
    const tripId = await openTrip(fixture);

    const stops = await sql()`INSERT INTO trip_stops (id, trip_id, position, store_id)
      VALUES (${randomUUID()}, ${tripId}, 1, ${storeId}) RETURNING id`;
    const stopId = first(stops).id;

    await closeTrip(tripId, 1300);

    await expect(sql()`UPDATE trip_stops SET done = true WHERE id = ${stopId}`).rejects.toThrow(
      /is closed: its stops are immutable/u,
    );
    await expect(sql()`DELETE FROM trip_stops WHERE id = ${stopId}`).rejects.toThrow(
      /is closed: its stops are immutable/u,
    );
    await expect(
      sql()`INSERT INTO trip_stops (id, trip_id, position, store_id)
        VALUES (${randomUUID()}, ${tripId}, 2, ${storeId})`,
    ).rejects.toThrow(/is closed: its stops are immutable/u);
  });

  it('rejects inserting, updating and deleting dock rows of a closed trip stop', async () => {
    const { storeId } = await createTestStore('immutable-docks');
    const fixture = await createDriverFixture('immutable-docks-driver');
    const tripId = await openTrip(fixture);

    const stops = await sql()`INSERT INTO trip_stops (id, trip_id, position, store_id)
      VALUES (${randomUUID()}, ${tripId}, 1, ${storeId}) RETURNING id`;
    const stopId = first(stops).id;

    const dockRows = await sql()`INSERT INTO trip_stop_docks (trip_stop_id, dock, carts)
      VALUES (${stopId}, 'A', 2) RETURNING dock`;
    expect(first(dockRows).dock).toBe('A');

    await closeTrip(tripId, 1400);

    await expect(
      sql()`UPDATE trip_stop_docks SET carts = 3 WHERE trip_stop_id = ${stopId} AND dock = 'A'`,
    ).rejects.toThrow(/is closed: its stops are immutable/u);
    await expect(
      sql()`DELETE FROM trip_stop_docks WHERE trip_stop_id = ${stopId} AND dock = 'A'`,
    ).rejects.toThrow(/is closed: its stops are immutable/u);
    await expect(
      sql()`INSERT INTO trip_stop_docks (trip_stop_id, dock, carts) VALUES (${stopId}, 'B', 1)`,
    ).rejects.toThrow(/is closed: its stops are immutable/u);
  });

  it('keeps an open trip editable', async () => {
    const { storeId } = await createTestStore('editable-open');
    const fixture = await createDriverFixture('editable-open-driver');
    const tripId = await openTrip(fixture);

    await expect(
      sql()`UPDATE trips SET load_label = 'morning' WHERE id = ${tripId}`,
    ).resolves.toBeDefined();
    await expect(
      sql()`INSERT INTO trip_stops (id, trip_id, position, store_id) VALUES (${randomUUID()}, ${tripId}, 1, ${storeId})`,
    ).resolves.toBeDefined();
  });
});

describe('dbReadinessCheck', () => {
  it('resolves once migrations are applied', async () => {
    await expect(dbReadinessCheck(sql())).resolves.toBeUndefined();
  });

  it('rejects when the database is unreachable', async () => {
    const dead = postgres('postgres://buskplu:buskplu@127.0.0.1:59999/buskplu_test', {
      max: 1,
      connect_timeout: 1,
    });
    try {
      await expect(dbReadinessCheck(dead)).rejects.toThrow();
    } finally {
      await dead.end({ timeout: 1 });
    }
  });
});

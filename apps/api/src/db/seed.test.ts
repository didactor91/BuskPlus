/**
 * T-100 · seeds (TDD §12 + 03-DOMAIN-PLANNER-SPEC §2): the real 93-store
 * catalog extracted from the legacy HTML is seeded into `stores` (S4), plus
 * the base client and the reference facility with its seven docks.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { beforeAll, afterAll, describe, expect, it } from 'vitest';

import { seed } from './seed';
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

const sql = () => db.sql;

describe('seed (client, facility, stores)', () => {
  it('refuses to seed before migrations are applied', async () => {
    await expect(seed(sql())).rejects.toThrow(/migrations are not applied/u);
  });

  it('applies migrations first so the schema exists', async () => {
    const result = await migrate(sql());
    expect(result.applied.length).toBeGreaterThan(0);
  });

  it('seeds the base client, the facility and 93 stores', async () => {
    const result = await seed(sql());

    expect(result.clientName).toBe('PlusFresc');
    expect(result.facilityCreated).toBe(true);
    expect(result.storesInserted).toBe(93);
    expect(result.storesTotal).toBe(93);
  });

  it('seeds exactly 93 unique real stores for PlusFresc', async () => {
    const rows = await sql()`SELECT s.shop_code, s.name FROM stores s
      JOIN clients c ON c.id = s.client_id
      WHERE c.name = 'PlusFresc' AND s.active`;
    expect(rows.length).toBe(93);
    expect(new Set(rows.map((r) => r.shop_code)).size).toBe(93);
  });

  it('keeps the real data of a sample store (S4)', async () => {
    const rows =
      await sql()`SELECT s.shop_code, s.name, s.address, s.city, s.lat, s.lng, s.phone, s.opening, s.has_wifi
      FROM stores s JOIN clients c ON c.id = s.client_id
      WHERE c.name = 'PlusFresc' AND s.shop_code = '01'`;
    const store = first(rows);

    expect(store.shop_code).toBe('01');
    expect(store.name).toBe('Plusfrésc: PLAÇA LA SAL');
    expect(store.address).toContain('PLAÇA LA SAL, 4');
    expect(store.address).toContain('LLEIDA ESPAÑA');
    expect(store.city).toBe('LLEIDA');
    expect(store.lat).toBeCloseTo(41.617016);
    expect(store.lng).toBeCloseTo(0.628293);
    expect(store.phone).toBe('973241053');
    expect(store.opening).toBe('9.00h a 14.30h -17.00 a 21.00h');
    expect(store.has_wifi).toBe(true);
  });

  it('keeps alphanumeric shop codes and their real data', async () => {
    const rows = await sql()`SELECT s.name, s.city, s.phone, s.has_wifi
      FROM stores s JOIN clients c ON c.id = s.client_id
      WHERE c.name = 'PlusFresc' AND s.shop_code = 'A0'`;
    const store = first(rows);

    expect(store.name).toBe('Plusfrésc: GOLMES');
    expect(store.city).toBe('GOLMES');
    expect(store.phone).toBe('973622256');
    expect(store.has_wifi).toBe(true);
  });

  it('keeps the real wifi flags and addresses with an empty line', async () => {
    const withoutWifi = await sql()`SELECT count(*)::int AS n FROM stores s
      JOIN clients c ON c.id = s.client_id
      WHERE c.name = 'PlusFresc' AND NOT s.has_wifi`;
    expect(first(withoutWifi).n).toBe(8);

    const emptyLine = await sql()`SELECT s.city, s.name FROM stores s
      JOIN clients c ON c.id = s.client_id
      WHERE c.name = 'PlusFresc' AND s.shop_code = '05'`;
    const store = first(emptyLine);
    expect(store.name).toBe('Plusfrésc: TORRES DE SEGRE');
    expect(store.city).toBe('TORRES DE SEGRE');
  });

  it('seeds the reference facility with entry 160 and its seven docks', async () => {
    const facilities = await sql()`SELECT f.id, f.name, f.entry_pos FROM facilities f
      JOIN clients c ON c.id = f.client_id WHERE c.name = 'PlusFresc'`;
    expect(facilities.length).toBe(1);
    const facility = first(facilities);
    expect(facility.name).toBe('SUPSA');
    expect(facility.entry_pos).toBe(160);

    const docks = await sql()`SELECT code, kind, pos FROM docks WHERE facility_id = ${facility.id}`;
    expect(docks.length).toBe(7);

    const byCode = new Map(docks.map((d) => [d.code, d]));
    const positions: Record<string, number> = { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 };
    const kinds: Record<string, string> = {
      A: 'dry',
      B: 'dry',
      C: 'fresh',
      D: 'unload',
      E: 'fresh',
      F: 'fresh',
      G: 'office',
    };
    for (const [code, pos] of Object.entries(positions)) {
      const dock = byCode.get(code);
      expect(dock, `dock ${code}`).toBeDefined();
      expect(dock?.pos).toBe(pos);
      expect(dock?.kind).toBe(kinds[code]);
    }
  });

  it('is idempotent: a second run changes nothing', async () => {
    const result = await seed(sql());

    expect(result.storesInserted).toBe(0);
    expect(result.storesTotal).toBe(93);
    expect(result.facilityCreated).toBe(false);

    const clients = await sql()`SELECT count(*)::int AS n FROM clients WHERE name = 'PlusFresc'`;
    expect(first(clients).n).toBe(1);

    const facilities = await sql()`SELECT count(*)::int AS n FROM facilities WHERE name = 'SUPSA'`;
    expect(first(facilities).n).toBe(1);

    const stores = await sql()`SELECT count(*)::int AS n FROM stores`;
    expect(first(stores).n).toBe(93);
  });

  it('rejects a stores.json whose declared totalShops does not match the shop list', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'buskplu-seed-'));
    try {
      const data = {
        source: 'unit-test',
        client: 'PlusFresc',
        totalShops: 2,
        shops: [
          {
            shopCode: 'X1',
            name: 'Tienda de prueba',
            address: 'Carrer de prova 1',
            city: 'Girona',
            lat: 41.9,
            lng: 2.8,
            phone: '972000003',
            opening: 'L-D 9:00-21:00',
            hasWifi: false,
          },
        ],
      };
      await writeFile(path.join(dir, 'stores.json'), JSON.stringify(data));

      await expect(seed(sql(), { dir })).rejects.toThrow(/declares 2 shops but holds 1/u);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

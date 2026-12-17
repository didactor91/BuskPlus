/**
 * Seed runner (TDD §12 + 03-DOMAIN-PLANNER-SPEC §2): idempotently seeds the
 * base client (PlusFresc), the reference SUPSA facility with its seven docks
 * (entry 160; D:0 E:25 C:40 G:85 B:90 A:230 F:430) and the real 93-store
 * catalog extracted once from the legacy HTML `application/json#data` block
 * (S4: the seeded catalog keeps the real data).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DOCK_KINDS, shopCodeSchema, type DockCode } from '@buskplu/schema';
import type { Sql } from 'postgres';
import { z } from 'zod';

export interface SeedOptions {
  /** Directory holding `stores.json` (default `apps/api/seeds`). */
  readonly dir?: string;
}

export interface SeedResult {
  readonly clientName: string;
  readonly facilityCreated: boolean;
  readonly docksSynced: number;
  readonly storesInserted: number;
  readonly storesTotal: number;
}

/** Base client seeded once per deployment. */
export const SEED_CLIENT_NAME = 'PlusFresc';

const DOCK_CODES: readonly DockCode[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

/** Dock positions per 03-DOMAIN-PLANNER-SPEC §2. */
const DOCK_POSITIONS: Readonly<Record<DockCode, number>> = {
  D: 0,
  E: 25,
  C: 40,
  G: 85,
  B: 90,
  A: 230,
  F: 430,
};

/** Human names for the seven docks of the reference facility (spec §1). */
const DOCK_NAMES: Readonly<Record<DockCode, string>> = {
  A: 'Seco abajo (pesados)',
  B: 'Seco arriba',
  C: 'Pescado',
  D: 'Descarga (vacíos)',
  E: 'Verdura',
  F: 'Carne',
  G: 'Oficina (Deca de envío)',
};

const FACILITY_NAME = 'SUPSA';
const FACILITY_ENTRY = 160;

const SEED_STORE_SCHEMA = z.object({
  shopCode: shopCodeSchema,
  name: z.string().min(1),
  address: z.string().min(1),
  city: z.string().min(1).nullable(),
  lat: z.number(),
  lng: z.number(),
  phone: z.string().min(1),
  opening: z.string().min(1),
  hasWifi: z.boolean(),
});

const SEED_DATA_SCHEMA = z.object({
  source: z.string().min(1),
  client: z.string().min(1),
  totalShops: z.number().int().positive(),
  shops: z.array(SEED_STORE_SCHEMA),
});

function defaultSeedsDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../seeds');
}

async function upsertClient(sql: Sql, name: string): Promise<string> {
  const existing = await sql<{ id: string }[]>`SELECT id FROM clients WHERE name = ${name}`;
  const found = existing[0]?.id;
  if (found !== undefined) {
    return found;
  }
  const inserted = await sql<
    { id: string }[]
  >`INSERT INTO clients (name) VALUES (${name}) RETURNING id`;
  const id = inserted[0]?.id;
  if (id === undefined) {
    throw new Error(`seed: failed to create client "${name}"`);
  }
  return id;
}

async function upsertFacility(
  sql: Sql,
  clientId: string,
): Promise<{ id: string; created: boolean }> {
  const existing = await sql<{ id: string }[]>`SELECT id FROM facilities
    WHERE client_id = ${clientId} AND name = ${FACILITY_NAME}`;
  const found = existing[0]?.id;
  if (found !== undefined) {
    return { id: found, created: false };
  }
  const inserted = await sql<{ id: string }[]>`INSERT INTO facilities (client_id, name, entry_pos)
    VALUES (${clientId}, ${FACILITY_NAME}, ${FACILITY_ENTRY}) RETURNING id`;
  const id = inserted[0]?.id;
  if (id === undefined) {
    throw new Error(`seed: failed to create facility "${FACILITY_NAME}"`);
  }
  return { id, created: true };
}

async function syncDocks(sql: Sql, facilityId: string): Promise<number> {
  for (const code of DOCK_CODES) {
    await sql`INSERT INTO docks (facility_id, code, name, kind, pos)
      VALUES (${facilityId}, ${code}, ${DOCK_NAMES[code]}, ${DOCK_KINDS[code]}, ${DOCK_POSITIONS[code]})
      ON CONFLICT (facility_id, code) DO UPDATE
      SET name = EXCLUDED.name, kind = EXCLUDED.kind, pos = EXCLUDED.pos`;
  }
  return DOCK_CODES.length;
}

export async function seed(sql: Sql, options: SeedOptions = {}): Promise<SeedResult> {
  const dir = options.dir ?? defaultSeedsDir();

  const tables = await sql`SELECT to_regclass('public.clients') IS NOT NULL AS ready`;
  if (tables[0]?.ready !== true) {
    throw new Error('seed: migrations are not applied (run migrate() first)');
  }

  const clientId = await upsertClient(sql, SEED_CLIENT_NAME);
  const facility = await upsertFacility(sql, clientId);
  const docksSynced = await syncDocks(sql, facility.id);

  const raw = JSON.parse(await readFile(path.join(dir, 'stores.json'), 'utf8')) as unknown;
  const data = SEED_DATA_SCHEMA.parse(raw);
  if (data.shops.length !== data.totalShops) {
    throw new Error(
      `seed: stores.json declares ${data.totalShops} shops but holds ${data.shops.length}`,
    );
  }

  let storesInserted = 0;
  for (const shop of data.shops) {
    const inserted = await sql<{ id: string }[]>`INSERT INTO stores
      (client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi)
      VALUES (${clientId}, ${shop.shopCode}, ${shop.name}, ${shop.address}, ${shop.city},
              ${shop.lat}, ${shop.lng}, ${shop.phone}, ${shop.opening}, ${shop.hasWifi})
      ON CONFLICT (client_id, shop_code) DO NOTHING
      RETURNING id`;
    if (inserted.length > 0) {
      storesInserted += inserted.length;
    }
  }

  const totals = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM stores WHERE client_id = ${clientId}`;
  const storesTotal = totals[0]?.n ?? 0;

  return {
    clientName: SEED_CLIENT_NAME,
    facilityCreated: facility.created,
    docksSynced,
    storesInserted,
    storesTotal,
  };
}

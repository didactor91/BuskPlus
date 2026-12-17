/**
 * T-103 · catalog repositories (TDD §7 `stores`, `facilities`, `docks`,
 * `user_clients`): SQL is always parameterized; rows are mapped to the
 * `@buskplu/schema` contracts and validated at the boundary.
 */
import type { Sql } from 'postgres';
import {
  dockCodeSchema,
  facilitySchema,
  storeSchema,
  type DockCode,
  type Facility,
  type Store,
} from '@buskplu/schema';

interface StoreRow {
  readonly id: string;
  readonly client_id: string;
  readonly shop_code: string;
  readonly name: string;
  readonly address: string | null;
  readonly city: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly phone: string | null;
  readonly opening: string | null;
  readonly has_wifi: boolean;
  readonly active: boolean;
}

function toStore(row: StoreRow): Store {
  return storeSchema.parse({
    id: row.id,
    clientId: row.client_id,
    shopCode: row.shop_code,
    name: row.name,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    phone: row.phone,
    opening: row.opening,
    hasWifi: row.has_wifi,
    active: row.active,
  });
}

/** Every store in the catalog (admin read). Deterministic ordering keeps the
 *  serialized body (and thus the ETag) stable. */
export async function listAllStores(sql: Sql): Promise<readonly Store[]> {
  const rows = await sql<
    StoreRow[]
  >`SELECT id, client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active
    FROM stores
    ORDER BY client_id, lower(name), shop_code`;
  return rows.map(toStore);
}

interface FacilityRow {
  readonly id: string;
  readonly client_id: string;
  readonly name: string;
  readonly entry_pos: number;
}

interface DockRow {
  readonly code: string;
  readonly pos: number;
}

export function toFacility(row: FacilityRow, docks: readonly DockRow[]): Facility {
  const positions = new Map<DockCode, number>();
  for (const dock of docks) {
    const code = dockCodeSchema.safeParse(dock.code);
    if (!code.success) {
      throw new Error(`unknown dock code "${dock.code}" in facility ${row.id}`);
    }
    if (positions.has(code.data)) {
      throw new Error(`duplicate dock code "${code.data}" in facility ${row.id}`);
    }
    positions.set(code.data, dock.pos);
  }
  return facilitySchema.parse({
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    entry: row.entry_pos,
    docks: Object.fromEntries(positions),
  });
}

/** Only the stores of the clients the user belongs to via `user_clients`. */
export async function listStoresForUserClients(
  sql: Sql,
  userId: string,
): Promise<readonly Store[]> {
  const rows = await sql<
    StoreRow[]
  >`SELECT s.id, s.client_id, s.shop_code, s.name, s.address, s.city, s.lat, s.lng, s.phone, s.opening, s.has_wifi, s.active
    FROM stores s
    WHERE EXISTS (
      SELECT 1 FROM user_clients uc
      WHERE uc.user_id = ${userId} AND uc.client_id = s.client_id
    )
    ORDER BY s.client_id, lower(s.name), s.shop_code`;
  return rows.map(toStore);
}

/** `null` when no facility carries the given id. */
export async function findFacility(sql: Sql, facilityId: string): Promise<FacilityRow | null> {
  const rows = await sql<FacilityRow[]>`SELECT id, client_id, name, entry_pos
    FROM facilities
    WHERE id = ${facilityId}`;
  return rows[0] ?? null;
}

/** Docks of a facility ordered by position (then code) for a stable body. */
export async function listFacilityDocks(sql: Sql, facilityId: string): Promise<readonly DockRow[]> {
  return sql<DockRow[]>`SELECT code, pos
    FROM docks
    WHERE facility_id = ${facilityId}
    ORDER BY pos, code`;
}

/** True when the user belongs to the client through `user_clients`. */
export async function isUserClientMember(
  sql: Sql,
  userId: string,
  clientId: string,
): Promise<boolean> {
  const rows = await sql<{ n: number }[]>`SELECT count(*)::int AS n
    FROM user_clients
    WHERE user_id = ${userId} AND client_id = ${clientId}`;
  return (rows[0]?.n ?? 0) > 0;
}

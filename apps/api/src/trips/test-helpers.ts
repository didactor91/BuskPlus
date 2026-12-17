/**
 * T-105 · test-only support shared by the plans/trips/sync integration tests
 * (TDD §10: API integration tests against a real PostgreSQL container,
 * reusing the auth harness). Not part of the module API; imported by
 * `*.test.ts` files only.
 */
import { randomBytes } from 'node:crypto';

import type { Sql } from 'postgres';

import { first } from '../auth/testing';

/** Generates a client-format UUIDv7 (unix-ms timestamp + v7/variant bits). */
export function uuidv7(): string {
  const bytes = randomBytes(16);
  const timestamp = BigInt(Date.now());
  bytes[0] = Number((timestamp >> 40n) & 0xffn);
  bytes[1] = Number((timestamp >> 32n) & 0xffn);
  bytes[2] = Number((timestamp >> 24n) & 0xffn);
  bytes[3] = Number((timestamp >> 16n) & 0xffn);
  bytes[4] = Number((timestamp >> 8n) & 0xffn);
  bytes[5] = Number(timestamp & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function seedClient(sql: Sql, name: string): Promise<string> {
  const rows = await sql<
    { id: string }[]
  >`INSERT INTO clients (name) VALUES (${name}) RETURNING id`;
  return first(rows).id;
}

export async function seedTruck(sql: Sql, plate: string, alias?: string): Promise<string> {
  const rows = await sql<{ id: string }[]>`INSERT INTO trucks (plate, alias)
    VALUES (${plate}, ${alias ?? null}) RETURNING id`;
  return first(rows).id;
}

export interface StoreSeed {
  readonly shopCode: string;
  readonly name: string;
  readonly active?: boolean;
}

export async function seedStore(sql: Sql, clientId: string, seed: StoreSeed): Promise<string> {
  const rows = await sql<{ id: string }[]>`INSERT INTO stores (client_id, shop_code, name, active)
    VALUES (${clientId}, ${seed.shopCode}, ${seed.name}, ${seed.active ?? true}) RETURNING id`;
  return first(rows).id;
}

export async function linkUserClient(sql: Sql, userId: string, clientId: string): Promise<void> {
  await sql`INSERT INTO user_clients (user_id, client_id) VALUES (${userId}, ${clientId})`;
}

export async function setUserDefaultClient(
  sql: Sql,
  userId: string,
  clientId: string,
): Promise<void> {
  await sql`UPDATE users SET default_client_id = ${clientId} WHERE id = ${userId}`;
}

// --- trip payload factories (client-side outbox shapes) ----------------------

export interface StopPayload {
  readonly id: string;
  readonly storeId: string;
  readonly types?: readonly string[];
  readonly carts?: number;
  readonly done?: boolean;
  readonly note?: string | null;
  readonly docks?: Readonly<Record<string, number>>;
}

export function makeStop(
  storeId: string,
  overrides: Partial<Omit<StopPayload, 'storeId'>> = {},
): StopPayload {
  return {
    id: uuidv7(),
    storeId,
    types: ['S', 'V'],
    carts: 3,
    done: false,
    note: null,
    docks: {},
    ...overrides,
  };
}

export interface TripPayload {
  readonly id: string;
  readonly clientId?: string;
  readonly truckId: string;
  readonly tripDate: string;
  readonly shift?: string | null;
  readonly kind?: string;
  readonly loadLabel?: string | null;
  readonly kmStart?: number;
  readonly stops?: readonly StopPayload[];
}

export function makeTripPayload(
  truckId: string,
  overrides: Partial<Omit<TripPayload, 'truckId'>> = {},
): TripPayload {
  return {
    id: uuidv7(),
    truckId,
    tripDate: '2026-03-10',
    shift: 'M',
    kind: 'ruta',
    loadLabel: 'Ruta 12',
    kmStart: 120_000,
    stops: [],
    ...overrides,
  };
}

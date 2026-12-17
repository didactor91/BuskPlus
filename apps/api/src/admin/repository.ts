/**
 * T-200 · admin repositories (TDD §7): parameterized SQL for clients, trucks,
 * users (with argon2id hashes, encrypted PII and the blind index),
 * `user_clients`, stores, facilities (with docks) and refuels.
 *
 * Conflicts surface as `AppError`s with stable codes:
 * - `*_EXISTS` (409) for unique violations,
 * - `*_IN_USE` (409) for FK violations on delete,
 * - `NOT_FOUND` (404) when a PATCH/DELETE id does not exist.
 *
 * Updates read the current row first and merge in JS, so every UPDATE sends
 * concrete parameter values (no SQL fragments).
 */
import { PostgresError, type Sql, type TransactionSql } from 'postgres';

type Db = Sql | TransactionSql;

/** Runs `run` in a transaction, or directly when `sql` is already one. */
async function withTransaction<T>(sql: Db, run: (tx: TransactionSql) => Promise<T>): Promise<T> {
  if ('rollback' in sql) {
    return run(sql);
  }
  return await sql.begin(run);
}
import { DOCK_KINDS, type Facility, type Store } from '@buskplu/schema';

import { blindIndex, decryptField, encryptField, normalizeEmail } from '../crypto';
import { hashPassword } from '../auth/password';
import type { EncKey } from '../core/config';
import { AppError } from '../core/errors';

import {
  UUID_SCHEMA,
  type ClientDto,
  type CreateClientInput,
  type CreateFacilityInput,
  type CreateRefuelInput,
  type CreateStoreInput,
  type CreateTruckInput,
  type CreateUserInput,
  type ListQuery,
  type Paged,
  type RefuelDto,
  type TruckDto,
  type UpdateClientInput,
  type UpdateFacilityInput,
  type UpdateStoreInput,
  type UpdateTruckInput,
  type UpdateUserInput,
  type UserDto,
} from './contracts';

// --- errors ---------------------------------------------------------------------

function conflict(code: string, detail: string): AppError {
  return new AppError({ code, status: 409, title: 'Conflict', detail });
}

function validationError(detail: string): AppError {
  return new AppError({ code: 'VALIDATION_ERROR', status: 400, title: 'Bad Request', detail });
}

function notFound(detail: string): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, title: 'Not Found', detail });
}

/** Unique-violation probe against a named constraint. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    error instanceof PostgresError &&
    error.code === '23505' &&
    (error.constraint_name === constraint || String(error.message).includes(constraint))
  );
}

/** FK-violation probe (a delete would orphan referenced rows). */
function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof PostgresError && error.code === '23503';
}

// --- existence validators (clean 400s instead of FK failures) ----------------------

/**
 * ILIKE pattern of the `q` text filter (T-210): `null` disables the filter
 * so the caller can always embed the same SQL clause. `%` and `_` in user
 * input are escaped so they match literally.
 */
function likePattern(q: string): string | null {
  if (q === '') return null;
  return `%${q.replace(/[\\%_]/g, '\\$&')}%`;
}

export async function assertClientExists(
  sql: Sql | TransactionSql,
  clientId: string,
): Promise<void> {
  const rows = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM clients WHERE id = ${clientId}`;
  if ((rows[0]?.n ?? 0) === 0) {
    throw validationError(`client ${clientId} does not exist`);
  }
}

export async function assertTruckExists(sql: Sql | TransactionSql, truckId: string): Promise<void> {
  const rows = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM trucks WHERE id = ${truckId}`;
  if ((rows[0]?.n ?? 0) === 0) {
    throw validationError(`truck ${truckId} does not exist`);
  }
}

export async function assertClientsExist(
  sql: Sql | TransactionSql,
  clientIds: readonly string[],
): Promise<void> {
  const unique = [...new Set(clientIds)];
  if (unique.length === 0) {
    return;
  }
  const rows = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM clients WHERE id = ANY(${unique}::uuid[])`;
  if ((rows[0]?.n ?? 0) < unique.length) {
    throw validationError('one or more clientIds do not exist');
  }
}

// --- clients ----------------------------------------------------------------------

interface ClientRow {
  readonly id: string;
  readonly name: string;
  readonly created_at: Date;
}

function toClient(row: ClientRow): ClientDto {
  return { id: row.id, name: row.name, createdAt: row.created_at.toISOString() };
}

export async function createClient(sql: Db, input: CreateClientInput): Promise<ClientDto> {
  try {
    const rows = await sql<ClientRow[]>`INSERT INTO clients (name) VALUES (${input.name})
      RETURNING id, name, created_at`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error('createClient: insert returned no row');
    }
    return toClient(row);
  } catch (error) {
    if (isUniqueViolation(error, 'clients_name_key')) {
      throw conflict('CLIENT_EXISTS', 'A client with this name already exists');
    }
    throw error;
  }
}

export async function updateClient(
  sql: Db,
  id: string,
  patch: UpdateClientInput,
): Promise<ClientDto> {
  const current = await sql<ClientRow[]>`SELECT id, name, created_at FROM clients WHERE id = ${id}`;
  const before = current[0];
  if (before === undefined) {
    throw notFound('Client not found');
  }
  const name = patch.name ?? before.name;
  try {
    const rows = await sql<ClientRow[]>`UPDATE clients SET name = ${name}
      WHERE id = ${id} RETURNING id, name, created_at`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error(`updateClient: client ${id} vanished after reading it`);
    }
    return toClient(row);
  } catch (error) {
    if (isUniqueViolation(error, 'clients_name_key')) {
      throw conflict('CLIENT_EXISTS', 'A client with this name already exists');
    }
    throw error;
  }
}

export async function deleteClient(sql: Db, id: string): Promise<void> {
  try {
    const rows = await sql<ClientRow[]>`DELETE FROM clients WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) {
      throw notFound('Client not found');
    }
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw conflict(
        'CLIENT_IN_USE',
        'The client is still referenced by stores, facilities or users',
      );
    }
    throw error;
  }
}

/** Admin list (T-210): clients ordered by name, filtered by `q`, paged. */
export async function listClients(sql: Sql, query: ListQuery): Promise<Paged<ClientDto>> {
  const pattern = likePattern(query.q);
  const counts = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM clients
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})`;
  const rows = await sql<ClientRow[]>`SELECT id, name, created_at FROM clients
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})
    ORDER BY name, id
    LIMIT ${query.limit} OFFSET ${query.offset}`;
  return { items: rows.map(toClient), total: counts[0]?.n ?? 0 };
}

// --- trucks ------------------------------------------------------------------------

interface TruckRow {
  readonly id: string;
  readonly plate: string;
  readonly alias: string | null;
  readonly active: boolean;
}

function toTruck(row: TruckRow): TruckDto {
  return { id: row.id, plate: row.plate, alias: row.alias, active: row.active };
}

export async function createTruck(sql: Db, input: CreateTruckInput): Promise<TruckDto> {
  try {
    const rows = await sql<TruckRow[]>`INSERT INTO trucks (plate, alias, active)
      VALUES (${input.plate}, ${input.alias}, ${input.active}) RETURNING id, plate, alias, active`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error('createTruck: insert returned no row');
    }
    return toTruck(row);
  } catch (error) {
    if (isUniqueViolation(error, 'trucks_plate_key')) {
      throw conflict('TRUCK_EXISTS', 'A truck with this plate already exists');
    }
    throw error;
  }
}

export async function updateTruck(sql: Db, id: string, patch: UpdateTruckInput): Promise<TruckDto> {
  const current = await sql<
    TruckRow[]
  >`SELECT id, plate, alias, active FROM trucks WHERE id = ${id}`;
  const before = current[0];
  if (before === undefined) {
    throw notFound('Truck not found');
  }
  const merged = {
    plate: patch.plate ?? before.plate,
    alias: 'alias' in patch ? (patch.alias ?? null) : before.alias,
    active: patch.active ?? before.active,
  };
  try {
    const rows = await sql<
      TruckRow[]
    >`UPDATE trucks SET plate = ${merged.plate}, alias = ${merged.alias}, active = ${merged.active}
      WHERE id = ${id} RETURNING id, plate, alias, active`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error(`updateTruck: truck ${id} vanished after reading it`);
    }
    return toTruck(row);
  } catch (error) {
    if (isUniqueViolation(error, 'trucks_plate_key')) {
      throw conflict('TRUCK_EXISTS', 'A truck with this plate already exists');
    }
    throw error;
  }
}

export async function deleteTruck(sql: Db, id: string): Promise<void> {
  try {
    const rows = await sql<TruckRow[]>`DELETE FROM trucks WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) {
      throw notFound('Truck not found');
    }
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw conflict('TRUCK_IN_USE', 'The truck is still referenced by trips, refuels or users');
    }
    throw error;
  }
}

/** Admin list (T-210): trucks ordered by plate, filtered by `q`, paged. */
export async function listTrucks(sql: Sql, query: ListQuery): Promise<Paged<TruckDto>> {
  const pattern = likePattern(query.q);
  const counts = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM trucks
    WHERE (${pattern}::text IS NULL OR plate ILIKE ${pattern} OR alias ILIKE ${pattern})`;
  const rows = await sql<TruckRow[]>`SELECT id, plate, alias, active FROM trucks
    WHERE (${pattern}::text IS NULL OR plate ILIKE ${pattern} OR alias ILIKE ${pattern})
    ORDER BY plate, id
    LIMIT ${query.limit} OFFSET ${query.offset}`;
  return { items: rows.map(toTruck), total: counts[0]?.n ?? 0 };
}

// --- users (argon2id + encrypted PII + blind index) ----------------------------------

interface UserCoreRow {
  readonly id: string;
  readonly role: string;
  readonly name: string;
  readonly default_truck_id: string | null;
  readonly default_client_id: string | null;
  readonly active: boolean;
}

const ROLE_VALUES: readonly UserDto['role'][] = ['admin', 'employee', 'driver'];

function parseRole(value: string): UserDto['role'] {
  const role = ROLE_VALUES.find((candidate) => candidate === value);
  if (role === undefined) {
    throw new Error(`unknown role "${value}"`);
  }
  return role;
}

function decryptUserField(
  stored: Uint8Array,
  encKeys: readonly EncKey[],
  userId: string,
  column: 'email_enc' | 'phone_enc' | 'dni_enc',
): Buffer {
  return decryptField({ table: 'users', column, id: userId }, stored, encKeys);
}

async function listUserClients(
  handle: Sql | TransactionSql,
  userId: string,
): Promise<readonly string[]> {
  const rows = await handle<
    { client_id: string }[]
  >`SELECT client_id FROM user_clients WHERE user_id = ${userId} ORDER BY client_id`;
  return rows.map((row) => row.client_id);
}

/** Builds the response DTO: PII is decrypted only at this boundary (TDD §9). */
async function toUserDto(
  handle: Sql | TransactionSql,
  encKeys: readonly EncKey[],
  row: UserCoreRow,
): Promise<UserDto> {
  const cipherRows = await handle<
    {
      email_enc: Buffer;
      phone_enc: Buffer | null;
      dni_enc: Buffer | null;
    }[]
  >`SELECT email_enc, phone_enc, dni_enc FROM users WHERE id = ${row.id}`;
  const cipher = cipherRows[0];
  if (cipher === undefined) {
    throw new Error(`user ${row.id} vanished while building its DTO`);
  }
  const email = decryptUserField(cipher.email_enc, encKeys, row.id, 'email_enc').toString('utf8');
  const phone =
    cipher.phone_enc === null
      ? null
      : decryptUserField(cipher.phone_enc, encKeys, row.id, 'phone_enc').toString('utf8');
  const dni =
    cipher.dni_enc === null
      ? null
      : decryptUserField(cipher.dni_enc, encKeys, row.id, 'dni_enc').toString('utf8');

  return {
    id: row.id,
    role: parseRole(row.role),
    name: row.name,
    email,
    phone,
    dni,
    defaultTruckId: row.default_truck_id,
    defaultClientId: row.default_client_id,
    clientIds: await listUserClients(handle, row.id),
    active: row.active,
  };
}

interface EncryptedUserFields {
  readonly emailEnc: Buffer;
  readonly emailBidx: Buffer;
  readonly phoneEnc: Buffer | null;
  readonly dniEnc: Buffer | null;
}

function encryptedFieldsOf(
  encKeys: readonly EncKey[],
  bidxKey: Uint8Array,
  userId: string,
  input: { readonly email: string; readonly phone: string | null; readonly dni: string | null },
): EncryptedUserFields {
  return {
    emailEnc: encryptField(
      { table: 'users', column: 'email_enc', id: userId },
      input.email,
      encKeys,
    ),
    emailBidx: blindIndex(normalizeEmail(input.email), bidxKey),
    phoneEnc:
      input.phone === null
        ? null
        : encryptField({ table: 'users', column: 'phone_enc', id: userId }, input.phone, encKeys),
    dniEnc:
      input.dni === null
        ? null
        : encryptField({ table: 'users', column: 'dni_enc', id: userId }, input.dni, encKeys),
  };
}

export async function createUser(
  sql: Db,
  encKeys: readonly EncKey[],
  bidxKey: Uint8Array,
  input: CreateUserInput,
): Promise<UserDto> {
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(input.password);
  const fields = encryptedFieldsOf(encKeys, bidxKey, userId, input);

  try {
    await withTransaction(sql, async (tx) => {
      await tx`INSERT INTO users (id, role, name, email_enc, email_bidx, phone_enc, dni_enc, password_hash, default_truck_id, default_client_id, active)
        VALUES (${userId}, ${input.role}, ${input.name}, ${fields.emailEnc}, ${fields.emailBidx},
                ${fields.phoneEnc}, ${fields.dniEnc}, ${passwordHash}, ${input.defaultTruckId},
                ${input.defaultClientId}, ${input.active})`;
      for (const clientId of input.clientIds) {
        await tx`INSERT INTO user_clients (user_id, client_id) VALUES (${userId}, ${clientId})`;
      }
    });
  } catch (error) {
    if (isUniqueViolation(error, 'users_email_bidx_key')) {
      throw conflict('EMAIL_TAKEN', 'A user with this email already exists');
    }
    if (isForeignKeyViolation(error)) {
      throw validationError('a referenced truck, client or clientIds entry does not exist');
    }
    throw error;
  }

  const rows = await sql<
    UserCoreRow[]
  >`SELECT id, role, name, default_truck_id, default_client_id, active
    FROM users WHERE id = ${userId}`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`createUser: user ${userId} vanished right after creation`);
  }
  return toUserDto(sql, encKeys, row);
}

export async function updateUser(
  sql: Db,
  encKeys: readonly EncKey[],
  bidxKey: Uint8Array,
  id: string,
  patch: UpdateUserInput,
): Promise<UserDto> {
  const currentRows = await sql<
    (UserCoreRow & {
      email_enc: Buffer;
      email_bidx: Buffer;
      phone_enc: Buffer | null;
      dni_enc: Buffer | null;
      password_hash: string;
    })[]
  >`SELECT id, role, name, default_truck_id, default_client_id, active,
       email_enc, email_bidx, phone_enc, dni_enc, password_hash
    FROM users WHERE id = ${id}`;
  const current = currentRows[0];
  if (current === undefined) {
    throw notFound('User not found');
  }

  // Only re-encrypt the fields whose plaintext actually changed; the others
  // keep their stored ciphertext byte for byte.
  const emailFields =
    patch.email === undefined
      ? null
      : encryptedFieldsOf(encKeys, bidxKey, id, { email: patch.email, phone: null, dni: null });
  const phoneEnc =
    patch.phone === undefined
      ? current.phone_enc
      : patch.phone === null
        ? null
        : encryptField({ table: 'users', column: 'phone_enc', id }, patch.phone, encKeys);
  const dniEnc =
    patch.dni === undefined
      ? current.dni_enc
      : patch.dni === null
        ? null
        : encryptField({ table: 'users', column: 'dni_enc', id }, patch.dni, encKeys);
  const passwordHash =
    patch.password === undefined ? current.password_hash : await hashPassword(patch.password);

  try {
    await withTransaction(sql, async (tx) => {
      await tx`UPDATE users SET
          role = ${patch.role ?? current.role},
          name = ${patch.name ?? current.name},
          email_enc = ${emailFields === null ? current.email_enc : emailFields.emailEnc},
          email_bidx = ${emailFields === null ? current.email_bidx : emailFields.emailBidx},
          phone_enc = ${phoneEnc},
          dni_enc = ${dniEnc},
          password_hash = ${passwordHash},
          default_truck_id = ${'defaultTruckId' in patch ? (patch.defaultTruckId ?? null) : current.default_truck_id},
          default_client_id = ${'defaultClientId' in patch ? (patch.defaultClientId ?? null) : current.default_client_id},
          active = ${patch.active ?? current.active}
        WHERE id = ${id}`;
      if (patch.clientIds !== undefined) {
        await tx`DELETE FROM user_clients WHERE user_id = ${id}`;
        for (const clientId of patch.clientIds) {
          await tx`INSERT INTO user_clients (user_id, client_id) VALUES (${id}, ${clientId})`;
        }
      }
    });
  } catch (error) {
    if (isUniqueViolation(error, 'users_email_bidx_key')) {
      throw conflict('EMAIL_TAKEN', 'A user with this email already exists');
    }
    if (isForeignKeyViolation(error)) {
      throw validationError('a referenced truck, client or clientIds entry does not exist');
    }
    throw error;
  }

  const rows = await sql<
    UserCoreRow[]
  >`SELECT id, role, name, default_truck_id, default_client_id, active
    FROM users WHERE id = ${id}`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`updateUser: user ${id} vanished inside its transaction`);
  }
  return toUserDto(sql, encKeys, row);
}

export async function deleteUser(sql: Db, id: string): Promise<void> {
  try {
    const rows = await sql<{ id: string }[]>`DELETE FROM users WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) {
      throw notFound('User not found');
    }
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw conflict(
        'USER_IN_USE',
        'The user is still referenced by trips, refuels or audit records',
      );
    }
    throw error;
  }
}

/**
 * Admin list (T-210): users ordered by name, filtered by `q` (name only —
 * emails are encrypted at rest so they are not searchable by substring).
 * PII is decrypted at this boundary only; the DTO never carries the password
 * hash or any ciphertext (TDD §9).
 */
export async function listUsers(
  sql: Sql,
  encKeys: readonly EncKey[],
  query: ListQuery,
): Promise<Paged<UserDto>> {
  const pattern = likePattern(query.q);
  const counts = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM users
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})`;
  const rows = await sql<
    UserCoreRow[]
  >`SELECT id, role, name, default_truck_id, default_client_id, active
    FROM users
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})
    ORDER BY name, id
    LIMIT ${query.limit} OFFSET ${query.offset}`;
  const items: UserDto[] = [];
  for (const row of rows) {
    items.push(await toUserDto(sql, encKeys, row));
  }
  return { items, total: counts[0]?.n ?? 0 };
}

// --- stores --------------------------------------------------------------------------

interface StoreDbRow {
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

function toStoreDto(row: StoreDbRow): Store {
  return {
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
  };
}

export async function createStore(sql: Db, input: CreateStoreInput): Promise<Store> {
  try {
    const rows = await sql<StoreDbRow[]>`INSERT INTO stores
        (client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active)
      VALUES (${input.clientId}, ${input.shopCode}, ${input.name}, ${input.address}, ${input.city},
              ${input.lat}, ${input.lng}, ${input.phone}, ${input.opening}, ${input.hasWifi}, ${input.active})
      RETURNING id, client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error('createStore: insert returned no row');
    }
    return toStoreDto(row);
  } catch (error) {
    if (isUniqueViolation(error, 'stores_client_id_shop_code_key')) {
      throw conflict('STORE_EXISTS', 'A store with this shop_code already exists for the client');
    }
    if (isForeignKeyViolation(error)) {
      throw validationError(`client ${input.clientId} does not exist`);
    }
    throw error;
  }
}

export async function updateStore(sql: Db, id: string, patch: UpdateStoreInput): Promise<Store> {
  const current = await sql<
    StoreDbRow[]
  >`SELECT id, client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active FROM stores WHERE id = ${id}`;
  const before = current[0];
  if (before === undefined) {
    throw notFound('Store not found');
  }
  const merged = {
    shopCode: patch.shopCode ?? before.shop_code,
    name: patch.name ?? before.name,
    address: 'address' in patch ? (patch.address ?? null) : before.address,
    city: 'city' in patch ? (patch.city ?? null) : before.city,
    lat: 'lat' in patch ? (patch.lat ?? null) : before.lat,
    lng: 'lng' in patch ? (patch.lng ?? null) : before.lng,
    phone: 'phone' in patch ? (patch.phone ?? null) : before.phone,
    opening: 'opening' in patch ? (patch.opening ?? null) : before.opening,
    hasWifi: patch.hasWifi ?? before.has_wifi,
    active: patch.active ?? before.active,
  };
  const rows = await sql<StoreDbRow[]>`UPDATE stores SET
      shop_code = ${merged.shopCode}, name = ${merged.name}, address = ${merged.address}, city = ${merged.city},
      lat = ${merged.lat}, lng = ${merged.lng}, phone = ${merged.phone}, opening = ${merged.opening},
      has_wifi = ${merged.hasWifi}, active = ${merged.active}
    WHERE id = ${id}
    RETURNING id, client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`updateStore: store ${id} vanished after reading it`);
  }
  return toStoreDto(row);
}

export async function deleteStore(sql: Db, id: string): Promise<void> {
  try {
    const rows = await sql<{ id: string }[]>`DELETE FROM stores WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) {
      throw notFound('Store not found');
    }
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw conflict('STORE_IN_USE', 'The store is still referenced by trips or plan stops');
    }
    throw error;
  }
}

/** Admin list (T-210): stores ordered by name, filtered by `q`, paged. */
export async function listStores(sql: Sql, query: ListQuery): Promise<Paged<Store>> {
  const pattern = likePattern(query.q);
  const counts = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM stores
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern} OR city ILIKE ${pattern} OR shop_code ILIKE ${pattern})`;
  const rows = await sql<
    StoreDbRow[]
  >`SELECT id, client_id, shop_code, name, address, city, lat, lng, phone, opening, has_wifi, active
    FROM stores
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern} OR city ILIKE ${pattern} OR shop_code ILIKE ${pattern})
    ORDER BY name, id
    LIMIT ${query.limit} OFFSET ${query.offset}`;
  return { items: rows.map(toStoreDto), total: counts[0]?.n ?? 0 };
}

// --- facilities with docks ------------------------------------------------------------

interface FacilityDbRow {
  readonly id: string;
  readonly client_id: string;
  readonly name: string;
  readonly entry_pos: number;
}

interface DockDbRow {
  readonly code: string;
  readonly pos: number;
}

function toFacilityDto(row: FacilityDbRow, docks: readonly DockDbRow[]): Facility {
  const positions: Record<string, number> = {};
  for (const dock of docks) {
    positions[dock.code] = dock.pos;
  }
  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    entry: row.entry_pos,
    docks: positions,
  };
}

/**
 * Inserts the dock rows of a facility. The dock `name` column is not part of
 * the facility contract (only code → position is), so it stores the code;
 * `kind` follows the standard mapping of the schema package.
 */
async function insertDocks(
  handle: Sql | TransactionSql,
  facilityId: string,
  docks: Readonly<Record<string, number>>,
): Promise<void> {
  for (const [code, pos] of Object.entries(docks)) {
    const kind = DOCK_KINDS[code as keyof typeof DOCK_KINDS];
    if (kind === undefined) {
      throw validationError(`unknown dock code "${code}"`);
    }
    await handle`INSERT INTO docks (facility_id, code, name, kind, pos)
      VALUES (${facilityId}, ${code}, ${code}, ${kind}, ${pos})`;
  }
}

export async function createFacility(sql: Db, input: CreateFacilityInput): Promise<Facility> {
  const facilityId = input.id ?? crypto.randomUUID();
  try {
    await withTransaction(sql, async (tx) => {
      await tx`INSERT INTO facilities (id, client_id, name, entry_pos)
        VALUES (${facilityId}, ${input.clientId}, ${input.name}, ${input.entry})`;
      await insertDocks(tx, facilityId, input.docks);
    });
  } catch (error) {
    if (isUniqueViolation(error, 'facilities_pkey')) {
      throw conflict('FACILITY_EXISTS', 'A facility with this id already exists');
    }
    if (isForeignKeyViolation(error)) {
      throw validationError(`client ${input.clientId} does not exist`);
    }
    throw error;
  }
  const created = await loadFacility(sql, facilityId);
  if (created === null) {
    throw new Error(`createFacility: facility ${facilityId} vanished right after creation`);
  }
  return created;
}

export async function updateFacility(
  sql: Db,
  id: string,
  patch: UpdateFacilityInput,
): Promise<Facility> {
  const current = await sql<
    FacilityDbRow[]
  >`SELECT id, client_id, name, entry_pos FROM facilities WHERE id = ${id}`;
  const before = current[0];
  if (before === undefined) {
    throw notFound('Facility not found');
  }
  await withTransaction(sql, async (tx) => {
    await tx`UPDATE facilities SET name = ${patch.name ?? before.name}, entry_pos = ${patch.entry ?? before.entry_pos}
      WHERE id = ${id}`;
    if (patch.docks !== undefined) {
      await tx`DELETE FROM docks WHERE facility_id = ${id}`;
      await insertDocks(tx, id, patch.docks);
    }
  });
  const updated = await loadFacility(sql, id);
  if (updated === null) {
    throw new Error(`updateFacility: facility ${id} vanished after updating it`);
  }
  return updated;
}

/** Loads a facility with its docks, or `null` when absent. */
export async function loadFacility(
  sql: Sql | TransactionSql,
  id: string,
): Promise<Facility | null> {
  if (!UUID_SCHEMA.safeParse(id).success) {
    return null;
  }
  const rows = await sql<
    FacilityDbRow[]
  >`SELECT id, client_id, name, entry_pos FROM facilities WHERE id = ${id}`;
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  const docks = await sql<
    DockDbRow[]
  >`SELECT code, pos FROM docks WHERE facility_id = ${id} ORDER BY pos, code`;
  return toFacilityDto(row, docks);
}

export async function deleteFacility(sql: Db, id: string): Promise<void> {
  const rows = await sql<{ id: string }[]>`DELETE FROM facilities WHERE id = ${id} RETURNING id`;
  if (rows.length === 0) {
    throw notFound('Facility not found');
  }
}

/** Admin list (T-210): facilities ordered by name, filtered by `q`, paged. */
export async function listFacilities(sql: Sql, query: ListQuery): Promise<Paged<Facility>> {
  const pattern = likePattern(query.q);
  const counts = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM facilities
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})`;
  const rows = await sql<FacilityDbRow[]>`SELECT id, client_id, name, entry_pos FROM facilities
    WHERE (${pattern}::text IS NULL OR name ILIKE ${pattern})
    ORDER BY name, id
    LIMIT ${query.limit} OFFSET ${query.offset}`;
  const items: Facility[] = [];
  for (const row of rows) {
    const docks = await sql<
      DockDbRow[]
    >`SELECT code, pos FROM docks WHERE facility_id = ${row.id} ORDER BY pos, code`;
    items.push(toFacilityDto(row, docks));
  }
  return { items, total: counts[0]?.n ?? 0 };
}

// --- refuels -------------------------------------------------------------------------

interface RefuelRow {
  readonly id: string;
  readonly driver_id: string;
  readonly truck_id: string;
  readonly refuel_date: Date;
  readonly km: number;
  readonly liters: string;
}

function toRefuelDto(row: RefuelRow): RefuelDto {
  return {
    id: row.id,
    driverId: row.driver_id,
    truckId: row.truck_id,
    refuelDate: row.refuel_date.toISOString().slice(0, 10),
    km: row.km,
    liters: Number(row.liters),
  };
}

export async function createRefuel(
  sql: Db,
  input: CreateRefuelInput,
  driverId: string,
): Promise<RefuelDto> {
  try {
    const rows = await sql<
      RefuelRow[]
    >`INSERT INTO refuels (id, driver_id, truck_id, refuel_date, km, liters)
      VALUES (${input.id}, ${driverId}, ${input.truckId}, ${input.refuelDate}, ${input.km}, ${input.liters})
      RETURNING id, driver_id, truck_id, refuel_date, km, liters`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error('createRefuel: insert returned no row');
    }
    return toRefuelDto(row);
  } catch (error) {
    if (isUniqueViolation(error, 'refuels_pkey')) {
      throw conflict('REFUEL_EXISTS', 'A refuel with this id already exists');
    }
    if (isForeignKeyViolation(error)) {
      throw validationError(`truck ${input.truckId} does not exist`);
    }
    throw error;
  }
}

export interface RefuelFilter {
  readonly driverId: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

/** Shared, fully parameterized WHERE of the refuel list queries. */
function refuelConditions(handle: Db, filter: RefuelFilter) {
  return handle`WHERE (${filter.driverId}::uuid IS NULL OR driver_id = ${filter.driverId}::uuid)
    AND (${filter.from}::date IS NULL OR refuel_date >= ${filter.from}::date)
    AND (${filter.to}::date IS NULL OR refuel_date <= ${filter.to}::date)`;
}

/** Lists refuels newest-first, filtered by driver and inclusive date range. */
export async function listRefuels(sql: Db, filter: RefuelFilter): Promise<readonly RefuelDto[]> {
  const rows = await sql<RefuelRow[]>`SELECT id, driver_id, truck_id, refuel_date, km, liters
    FROM refuels
    ${refuelConditions(sql, filter)}
    ORDER BY refuel_date DESC, km DESC, id`;
  return rows.map(toRefuelDto);
}

/** Admin paged list (T-210): same order and filters, plus limit/offset. */
export async function listAdminRefuels(
  sql: Sql,
  filter: RefuelFilter & { readonly limit: number; readonly offset: number },
): Promise<Paged<RefuelDto>> {
  const counts = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM refuels ${refuelConditions(sql, filter)}`;
  const rows = await sql<RefuelRow[]>`SELECT id, driver_id, truck_id, refuel_date, km, liters
    FROM refuels
    ${refuelConditions(sql, filter)}
    ORDER BY refuel_date DESC, km DESC, id
    LIMIT ${filter.limit} OFFSET ${filter.offset}`;
  return { items: rows.map(toRefuelDto), total: counts[0]?.n ?? 0 };
}

/**
 * T-105 · trip repository (TDD §7 `trips` + `trip_stops` + `trip_stop_docks`):
 * parameterized SQL for the driver trips, with optimistic concurrency
 * (ADR-007), the one-open-trip-per-driver invariant and the encrypted `note`.
 *
 * Conflicts surface as `AppError`s with stable codes so the routes and the
 * sync module share one behavior:
 * - `TRIP_OPEN_CONFLICT` (409): the driver already has an open trip (§7
 *   unique partial index).
 * - `VERSION_CONFLICT` (409): stale `version` on an update (ADR-007).
 * - `TRIP_CLOSED` (409): the trip is closed and immutable (§7 trigger and
 *   ADR-007; checked in the service too so the error is clean).
 * - `TRIP_ID_CONFLICT` (403): the trip id exists and belongs to someone else.
 */
import { PostgresError, type Sql, type TransactionSql } from 'postgres';
import type { EncKey } from '../core/config';
import { AppError } from '../core/errors';
import { decryptField, encryptField } from '../crypto';
import { tripSchema, tripStopSchema } from '@buskplu/schema';

import type { AuthUser } from '../auth';
import { isUserClientMember } from '../catalog';

import type { TripDto, TripStopDto, TripStopInput } from './contracts';

export interface CreateTripCommand {
  readonly id: string;
  readonly clientId: string;
  readonly driverId: string;
  readonly truckId: string;
  readonly tripDate: string;
  readonly shift: string | null;
  readonly kind: string;
  readonly loadLabel: string | null;
  readonly kmStart: number;
  readonly stops: readonly TripStopInput[];
}

/** Builds the insert command from a validated create payload. */
export function createCommandOf(
  input: {
    readonly id: string;
    readonly truckId: string;
    readonly tripDate: string;
    readonly shift: string | null;
    readonly kind: string;
    readonly loadLabel: string | null;
    readonly kmStart: number;
    readonly stops: readonly TripStopInput[];
  },
  clientId: string,
  driverId: string,
): CreateTripCommand {
  return {
    id: input.id,
    clientId,
    driverId,
    truckId: input.truckId,
    tripDate: input.tripDate,
    shift: input.shift,
    kind: input.kind,
    loadLabel: input.loadLabel,
    kmStart: input.kmStart,
    stops: input.stops,
  };
}

export interface UpdateTripPatch {
  readonly truckId?: string;
  readonly tripDate?: string;
  readonly shift?: string | null;
  readonly kind?: string;
  readonly loadLabel?: string | null;
  readonly kmStart?: number;
  readonly stops?: readonly TripStopInput[];
}

interface TripRow {
  readonly id: string;
  readonly client_id: string;
  readonly driver_id: string;
  readonly truck_id: string;
  readonly trip_date: Date;
  readonly shift: string | null;
  readonly kind: string;
  readonly load_label: string | null;
  readonly status: string;
  readonly km_start: number;
  readonly km_end: number | null;
  readonly opened_at: Date;
  readonly closed_at: Date | null;
  readonly version: number;
}

interface StopRow {
  readonly id: string;
  readonly trip_id: string;
  readonly position: number;
  readonly store_id: string;
  readonly types: string[];
  readonly carts: number;
  readonly done: boolean;
  readonly note_enc: Buffer | null;
}

interface DockRow {
  readonly trip_stop_id: string;
  readonly dock: string;
  readonly carts: number;
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function isoDateTime(value: Date): string {
  return value.toISOString();
}

function conflict(code: string, detail: string): AppError {
  return new AppError({ code, status: 409, title: 'Conflict', detail });
}

function validationError(detail: string): AppError {
  return new AppError({ code: 'VALIDATION_ERROR', status: 400, title: 'Bad Request', detail });
}

function forbidden(detail: string): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, title: 'Forbidden', detail });
}

function notFound(): AppError {
  return new AppError({
    code: 'NOT_FOUND',
    status: 404,
    title: 'Not Found',
    detail: 'Trip not found',
  });
}

/** Unique-violation probe against a named constraint. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    error instanceof PostgresError &&
    error.code === '23505' &&
    (error.constraint_name === constraint || String(error.message).includes(constraint))
  );
}

// --- mapping -----------------------------------------------------------------

function mapStop(
  row: StopRow,
  docks: Readonly<Record<string, number>>,
  encKeys: readonly EncKey[],
): TripStopDto {
  const note =
    row.note_enc === null
      ? null
      : decryptField(
          { table: 'trip_stops', column: 'note_enc', id: row.id },
          row.note_enc,
          encKeys,
        ).toString('utf8');
  return {
    ...tripStopSchema.parse({
      id: row.id,
      position: row.position,
      storeId: row.store_id,
      types: row.types,
      carts: row.carts,
      done: row.done,
    }),
    note,
    docks,
  };
}

interface DocksByStop {
  get(stopId: string): Readonly<Record<string, number>>;
}

function docksByStopOf(dockRows: readonly DockRow[]): DocksByStop {
  const map = new Map<string, Record<string, number>>();
  for (const dock of dockRows) {
    const entry = map.get(dock.trip_stop_id) ?? {};
    entry[dock.dock] = dock.carts;
    map.set(dock.trip_stop_id, entry);
  }
  return { get: (stopId) => map.get(stopId) ?? {} };
}

function mapTrip(
  row: TripRow,
  stopRows: readonly StopRow[],
  dockRows: readonly DockRow[],
  encKeys: readonly EncKey[],
): TripDto {
  const docks = docksByStopOf(dockRows);
  const mappedStops = stopRows.map((stop) => mapStop(stop, docks.get(stop.id), encKeys));
  const parsed = tripSchema.parse({
    id: row.id,
    clientId: row.client_id,
    driverId: row.driver_id,
    truckId: row.truck_id,
    tripDate: isoDate(row.trip_date),
    shift: row.shift,
    kind: row.kind,
    loadLabel: row.load_label,
    status: row.status,
    kmStart: row.km_start,
    kmEnd: row.km_end,
    openedAt: isoDateTime(row.opened_at),
    closedAt: row.closed_at === null ? null : isoDateTime(row.closed_at),
    version: row.version,
    stops: mappedStops,
  });
  // Re-attach the stop extensions the core contract does not carry (the
  // contract parse strips unknown keys by design). Same order in, same out.
  return {
    ...parsed,
    stops: mappedStops.map((source, index) => {
      const parsedStop = parsed.stops[index];
      if (parsedStop === undefined || parsedStop.id !== source.id) {
        throw new Error(`trip ${row.id}: contract parse dropped stop ${source.id}`);
      }
      return { ...parsedStop, note: source.note, docks: source.docks };
    }),
  };
}

// --- validation helpers ------------------------------------------------------

/** The truck must exist (TDD §7 `trucks`). */
export async function validateTruckExists(
  sql: Sql | TransactionSql,
  truckId: string,
): Promise<void> {
  const rows = await sql<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM trucks WHERE id = ${truckId}`;
  if ((rows[0]?.n ?? 0) === 0) {
    throw validationError(`truck ${truckId} does not exist`);
  }
}

/**
 * Every stop must reference a store of the SAME client (TDD §7: stores are
 * client-scoped), so a trip cannot carry another client's catalog.
 */
export async function validateStoresBelongToClient(
  sql: Sql | TransactionSql,
  clientId: string,
  storeIds: readonly string[],
): Promise<void> {
  const unique = new Set(storeIds);
  if (unique.size === 0) {
    return;
  }
  const rows = await sql<{ n: number }[]>`SELECT count(*)::int AS n
    FROM stores
    WHERE client_id = ${clientId} AND id = ANY(${[...unique]}::uuid[])`;
  if ((rows[0]?.n ?? 0) < unique.size) {
    throw validationError('stops must reference stores of the trip client');
  }
}

/**
 * Resolves the client of a driver trip (TDD §8 authorization): an explicit
 * `clientId` must be one of the driver's clients (`user_clients`); otherwise
 * the driver's `default_client_id`; otherwise the single membership; without
 * any, the payload must carry the client explicitly.
 */
export async function resolveClientForDriver(
  sql: Sql,
  user: AuthUser,
  requested: string | undefined,
): Promise<string> {
  if (requested !== undefined) {
    if (!(await isUserClientMember(sql, user.id, requested))) {
      throw forbidden('You do not belong to this client');
    }
    return requested;
  }
  const users = await sql<
    { default_client_id: string | null }[]
  >`SELECT default_client_id FROM users WHERE id = ${user.id}`;
  const defaultClient = users[0]?.default_client_id;
  if (defaultClient !== null && defaultClient !== undefined) {
    return defaultClient;
  }
  const memberships = await sql<
    { client_id: string }[]
  >`SELECT client_id FROM user_clients WHERE user_id = ${user.id} ORDER BY client_id`;
  if (memberships.length === 1) {
    const single = memberships[0]?.client_id;
    if (single !== undefined) {
      return single;
    }
  }
  throw validationError('clientId is required: the driver has no single client assigned');
}

// --- row loading (pool or transaction) ---------------------------------------

/** Loads the full trip inside whatever handle the caller owns. */
async function loadTripRows(
  handle: Sql | TransactionSql,
  tripId: string,
): Promise<{
  readonly trip: TripRow | null;
  readonly stops: readonly StopRow[];
  readonly docks: readonly DockRow[];
}> {
  const trips = await handle<
    TripRow[]
  >`SELECT id, client_id, driver_id, truck_id, trip_date, shift, kind, load_label, status, km_start, km_end, opened_at, closed_at, version
    FROM trips WHERE id = ${tripId}`;
  const trip = trips[0] ?? null;
  if (trip === null) {
    return { trip: null, stops: [], docks: [] };
  }
  const stops = await handle<
    StopRow[]
  >`SELECT id, trip_id, position, store_id, types, carts, done, note_enc
    FROM trip_stops WHERE trip_id = ${tripId} ORDER BY position`;
  const docks =
    stops.length === 0
      ? []
      : await handle<DockRow[]>`SELECT trip_stop_id, dock, carts FROM trip_stop_docks
        WHERE trip_stop_id = ANY(${stops.map((stop) => stop.id)}::uuid[])`;
  return { trip, stops, docks };
}

// --- stop insertion (shared by create and update) -----------------------------

async function insertStops(
  handle: Sql | TransactionSql,
  encKeys: readonly EncKey[],
  tripId: string,
  stops: readonly TripStopInput[],
): Promise<void> {
  for (const [position, stop] of stops.entries()) {
    const noteEnc =
      stop.note === null
        ? null
        : encryptField(
            { table: 'trip_stops', column: 'note_enc', id: stop.id },
            stop.note,
            encKeys,
          );
    await handle`INSERT INTO trip_stops (id, trip_id, position, store_id, types, carts, done, note_enc)
      VALUES (${stop.id}, ${tripId}, ${position}, ${stop.storeId}, ${stop.types}, ${stop.carts}, ${stop.done}, ${noteEnc})`;
    for (const [dock, carts] of Object.entries(stop.docks)) {
      await handle`INSERT INTO trip_stop_docks (trip_stop_id, dock, carts)
        VALUES (${stop.id}, ${dock}, ${carts})`;
    }
  }
}

// --- commands ----------------------------------------------------------------

/** Inserts the trip and its stops in one transaction. Throws conflict errors. */
export async function createTrip(
  sql: Sql,
  encKeys: readonly EncKey[],
  command: CreateTripCommand,
): Promise<void> {
  try {
    await sql.begin(async (tx) => {
      await tx`INSERT INTO trips (id, client_id, driver_id, truck_id, trip_date, shift, kind, load_label, status, km_start)
        VALUES (${command.id}, ${command.clientId}, ${command.driverId}, ${command.truckId}, ${command.tripDate},
                ${command.shift}, ${command.kind}, ${command.loadLabel}, 'open', ${command.kmStart})`;
      await insertStops(tx, encKeys, command.id, command.stops);
    });
  } catch (error) {
    if (isUniqueViolation(error, 'one_open_trip_per_driver')) {
      throw conflict('TRIP_OPEN_CONFLICT', 'The driver already has an open trip');
    }
    if (isUniqueViolation(error, 'trips_pkey')) {
      throw conflict('TRIP_ID_CONFLICT', 'A trip with this id already exists');
    }
    throw error;
  }
}

/**
 * Applies a partial update with optimistic concurrency (ADR-007): the stored
 * `version` must equal `expectedVersion`; the version is bumped by exactly
 * one. Closed trips are rejected first (immutable, TDD §7).
 */
export async function updateTrip(
  sql: Sql,
  encKeys: readonly EncKey[],
  tripId: string,
  expectedVersion: number,
  patch: UpdateTripPatch,
): Promise<TripDto> {
  return sql.begin(async (tx) => {
    const current = await loadTripRows(tx, tripId);
    const row = current.trip;
    if (row === null) {
      throw notFound();
    }
    if (row.status === 'closed') {
      throw conflict('TRIP_CLOSED', 'A closed trip cannot be modified');
    }
    if (row.version !== expectedVersion) {
      throw conflict(
        'VERSION_CONFLICT',
        `Expected version ${expectedVersion}, but the trip is at version ${row.version}`,
      );
    }

    const nextVersion = row.version + 1;
    await tx`UPDATE trips SET
        truck_id = ${patch.truckId ?? row.truck_id},
        trip_date = ${patch.tripDate ?? isoDate(row.trip_date)},
        shift = ${'shift' in patch ? (patch.shift ?? null) : row.shift},
        kind = ${patch.kind ?? row.kind},
        load_label = ${'loadLabel' in patch ? (patch.loadLabel ?? null) : row.load_label},
        km_start = ${patch.kmStart ?? row.km_start},
        version = ${nextVersion},
        updated_at = now()
      WHERE id = ${tripId}`;

    if (patch.stops !== undefined) {
      await tx`DELETE FROM trip_stops WHERE trip_id = ${tripId}`;
      await insertStops(tx, encKeys, tripId, patch.stops);
    }

    const updated = await loadTripRows(tx, tripId);
    const updatedRow = updated.trip;
    if (updatedRow === null) {
      throw new Error(`updateTrip: trip ${tripId} vanished inside its transaction`);
    }
    return mapTrip(updatedRow, updated.stops, updated.docks, encKeys);
  });
}

/** Closes the trip with its final km (TDD §8); closed trips are immutable. */
export async function closeTrip(
  sql: Sql,
  encKeys: readonly EncKey[],
  tripId: string,
  kmEnd: number,
): Promise<TripDto> {
  return sql.begin(async (tx) => {
    const current = await loadTripRows(tx, tripId);
    const row = current.trip;
    if (row === null) {
      throw notFound();
    }
    if (row.status === 'closed') {
      throw conflict('TRIP_CLOSED', 'The trip is already closed');
    }
    if (kmEnd < row.km_start) {
      throw validationError('km_end must be greater than or equal to km_start');
    }

    const nextVersion = row.version + 1;
    await tx`UPDATE trips SET status = 'closed', km_end = ${kmEnd}, closed_at = now(), version = ${nextVersion}, updated_at = now()
      WHERE id = ${tripId}`;

    const updated = await loadTripRows(tx, tripId);
    const updatedRow = updated.trip;
    if (updatedRow === null) {
      throw new Error(`closeTrip: trip ${tripId} vanished inside its transaction`);
    }
    return mapTrip(updatedRow, updated.stops, updated.docks, encKeys);
  });
}

// --- queries -----------------------------------------------------------------

/** Loads one trip with its stops and docks, or `null` when absent. */
export async function loadTrip(
  sql: Sql,
  encKeys: readonly EncKey[],
  tripId: string,
): Promise<TripDto | null> {
  const { trip, stops, docks } = await loadTripRows(sql, tripId);
  return trip === null ? null : mapTrip(trip, stops, docks, encKeys);
}

export interface TripFilter {
  readonly driverId: string | null;
  readonly from: string | null;
  readonly to: string | null;
}

/** Lists trips newest-first, filtered by driver and inclusive date range. */
export async function listTrips(
  sql: Sql,
  encKeys: readonly EncKey[],
  filter: TripFilter,
): Promise<readonly TripDto[]> {
  const rows = await sql<
    TripRow[]
  >`SELECT id, client_id, driver_id, truck_id, trip_date, shift, kind, load_label, status, km_start, km_end, opened_at, closed_at, version
    FROM trips
    WHERE (${filter.driverId}::uuid IS NULL OR driver_id = ${filter.driverId}::uuid)
      AND (${filter.from}::date IS NULL OR trip_date >= ${filter.from}::date)
      AND (${filter.to}::date IS NULL OR trip_date <= ${filter.to}::date)
    ORDER BY trip_date DESC, opened_at DESC, id`;
  if (rows.length === 0) {
    return [];
  }

  const tripIds = rows.map((row) => row.id);
  const stops = await sql<
    StopRow[]
  >`SELECT id, trip_id, position, store_id, types, carts, done, note_enc
    FROM trip_stops WHERE trip_id = ANY(${tripIds}::uuid[]) ORDER BY position`;
  const stopsByTrip = new Map<string, StopRow[]>();
  for (const row of rows) {
    stopsByTrip.set(row.id, []);
  }
  for (const stop of stops) {
    stopsByTrip.get(stop.trip_id)?.push(stop);
  }
  const dockRows =
    stops.length === 0
      ? []
      : await sql<DockRow[]>`SELECT trip_stop_id, dock, carts FROM trip_stop_docks
        WHERE trip_stop_id = ANY(${stops.map((stop) => stop.id)}::uuid[])`;

  return rows.map((row) => {
    const stopRows = stopsByTrip.get(row.id) ?? [];
    return mapTrip(row, stopRows, dockRows, encKeys);
  });
}

/**
 * T-105 · sync routes (TDD §8 + §5.3 + ADR-007): `POST /api/v1/sync` — an
 * idempotent batch of outbox mutations for drivers.
 *
 * - Every mutation carries a UUIDv7 idempotency key (TDD §5.3). Applied
 *   mutations are recorded in `audit_log` (TDD §8) with their key, so a
 *   replay answers `duplicate` for each already-applied mutation and writes
 *   nothing twice — even when later mutations of the same batch have since
 *   evolved the trip.
 * - Conflicts are resolved by `version`: an update is applied only against
 *   the exact stored version; a stale one is a per-operation conflict.
 * - A closed trip cannot be modified (TDD §7): updates are conflicts, and a
 *   close replay with the same `km_end` is a duplicate.
 * - The batch never aborts as a whole: each mutation answers on its own.
 */
import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';

import { writeAudit, type AuthUser } from '../auth';
import { authGuard, requireUser, roleGuard } from '../auth';
import {
  createRateLimiter,
  rateLimitPreHandler,
  type RateLimiterOptions,
} from '../auth/rate-limit';
import type { AppConfig, EncKey } from '../core/config';
import { AppError } from '../core/errors';

import { contentOfCommand, contentOfTrip, contentsEqual, mergedContent } from '../trips/content';
import { parseBody } from '../trips/contracts';
import {
  closeTrip,
  createCommandOf,
  createTrip,
  loadTrip,
  resolveClientForDriver,
  validateStoresBelongToClient,
  validateTruckExists,
  type CreateTripCommand,
} from '../trips/repository';
import { applyTripUpdate } from '../trips/routes';

import { syncRequestSchema, type SyncMutation, type SyncOpResult } from './contracts';

const WRITE_RATE_DEFAULT: RateLimiterOptions = { windowMs: 60_000, max: 120 };

export interface SyncRoutesOptions {
  readonly config: AppConfig;
  readonly sql: Sql;
  /** Per-IP budget for the sync endpoint (TDD §6). */
  readonly writeRate?: RateLimiterOptions;
}

function tripIdConflict(): AppError {
  // Never disclose another driver's trip to the caller.
  return new AppError({
    code: 'TRIP_ID_CONFLICT',
    status: 403,
    title: 'Conflict',
    detail: 'Trip id already in use',
  });
}

function forbidden(): AppError {
  return new AppError({
    code: 'FORBIDDEN',
    status: 403,
    title: 'Forbidden',
    detail: 'You do not own this trip',
  });
}

function conflict(code: string, detail: string, currentVersion?: number): AppError {
  const error = new AppError({ code, status: 409, title: 'Conflict', detail });
  if (currentVersion !== undefined) {
    Object.assign(error, { currentVersion });
  }
  return error;
}

/**
 * Idempotency ledger (TDD §8 audit_log): an applied sync mutation left an
 * audit row carrying its mutation key, so a replay is recognized as a
 * duplicate instead of re-derived from mutable trip content.
 *
 * The `diff` jsonb is read encoding-agnostically (`#>> '{}'` unwraps a
 * double-encoded jsonb string and is a no-op for a proper object), so the
 * probe keeps working whichever writer stored the row.
 */
async function wasMutationApplied(
  sql: Sql,
  tripId: string,
  action: string,
  mutationId: string,
): Promise<boolean> {
  const rows = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_log
    WHERE entity = 'trip' AND entity_id = ${tripId}
      AND action = ${action}
      AND ((diff #>> '{}'::text[])::jsonb ->> 'mutation_id') = ${mutationId}`;
  return (rows[0]?.n ?? 0) > 0;
}

function result(
  mutation: SyncMutation,
  status: SyncOpResult['status'],
  extra: Partial<SyncOpResult> = {},
): SyncOpResult {
  return { id: mutation.id, tripId: mutation.tripId, type: mutation.type, status, ...extra };
}

/** Loads the trip and rejects another driver's trip without disclosure. */
async function requireOwnTrip(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  tripId: string,
): Promise<NonNullable<Awaited<ReturnType<typeof loadTrip>>>> {
  const trip = await loadTrip(sql, encKeys, tripId);
  if (trip === null) {
    throw new AppError({
      code: 'TRIP_NOT_FOUND',
      status: 404,
      title: 'Not Found',
      detail: 'Trip not found',
    });
  }
  if (trip.driverId !== user.id) {
    throw forbidden();
  }
  return trip;
}

async function applyCreate(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  mutation: SyncMutation & { readonly type: 'trip.create' },
): Promise<SyncOpResult> {
  const payload = { ...mutation.payload, id: mutation.tripId };
  const existing = await loadTrip(sql, encKeys, mutation.tripId);
  if (existing !== null) {
    if (existing.driverId !== user.id) {
      throw tripIdConflict();
    }
    // Replay of the very same outbox mutation → duplicate, whatever later
    // mutations have done to the trip since (ADR-007 idempotency key).
    if (await wasMutationApplied(sql, mutation.tripId, 'trip.created', mutation.id)) {
      return result(mutation, 'duplicate', { version: existing.version });
    }
    if (payload.clientId !== undefined && payload.clientId !== existing.clientId) {
      throw conflict('TRIP_EXISTS', 'A different trip already uses this id');
    }
    const target: CreateTripCommand = createCommandOf(
      payload,
      payload.clientId ?? existing.clientId,
      user.id,
    );
    if (contentsEqual(contentOfTrip(existing), contentOfCommand(target))) {
      return result(mutation, 'duplicate', { version: existing.version });
    }
    throw conflict('TRIP_EXISTS', 'A different trip already uses this id');
  }

  const clientId = await resolveClientForDriver(sql, user, payload.clientId);
  await validateTruckExists(sql, payload.truckId);
  await validateStoresBelongToClient(
    sql,
    clientId,
    payload.stops.map((stop) => stop.storeId),
  );
  await createTrip(sql, encKeys, createCommandOf(payload, clientId, user.id));
  await writeAudit(sql, {
    actorId: user.id,
    action: 'trip.created',
    entity: 'trip',
    entityId: mutation.tripId,
    diff: {
      km_start: payload.kmStart,
      stops: payload.stops.length,
      via: 'sync',
      mutation_id: mutation.id,
    },
  });
  return result(mutation, 'applied', { version: 1 });
}

async function applyUpdate(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  mutation: SyncMutation & { readonly type: 'trip.update' },
): Promise<SyncOpResult> {
  const current = await requireOwnTrip(sql, encKeys, user, mutation.tripId);
  if (await wasMutationApplied(sql, mutation.tripId, 'trip.updated', mutation.id)) {
    return result(mutation, 'duplicate', { version: current.version });
  }
  if (current.status === 'closed') {
    throw conflict('TRIP_CLOSED', 'A closed trip cannot be modified');
  }

  const target = mergedContent(current, mutation.payload);
  if (mutation.payload.version === current.version) {
    const updated = await applyTripUpdate(sql, encKeys, user, mutation.tripId, mutation.payload, {
      via: 'sync',
      mutation_id: mutation.id,
    });
    return result(mutation, 'applied', { version: updated.version });
  }
  // ADR-007 replay fallback (mutation applied through the REST route, which
  // leaves no ledger row): the same change is already stored.
  if (
    mutation.payload.version === current.version - 1 &&
    contentsEqual(contentOfTrip(current), target)
  ) {
    return result(mutation, 'duplicate', { version: current.version });
  }
  throw conflict(
    'VERSION_CONFLICT',
    `Expected version ${mutation.payload.version}, but the trip is at version ${current.version}`,
    current.version,
  );
}

async function applyClose(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  mutation: SyncMutation & { readonly type: 'trip.close' },
): Promise<SyncOpResult> {
  const current = await requireOwnTrip(sql, encKeys, user, mutation.tripId);
  if (current.status === 'closed') {
    if (await wasMutationApplied(sql, mutation.tripId, 'trip.closed', mutation.id)) {
      return result(mutation, 'duplicate', { version: current.version });
    }
    if (current.kmEnd === mutation.payload.kmEnd) {
      return result(mutation, 'duplicate', { version: current.version });
    }
    throw conflict('TRIP_CLOSED', 'The trip is already closed with a different km_end');
  }

  const closed = await closeTrip(sql, encKeys, mutation.tripId, mutation.payload.kmEnd);
  await writeAudit(sql, {
    actorId: user.id,
    action: 'trip.closed',
    entity: 'trip',
    entityId: mutation.tripId,
    diff: {
      km_end: mutation.payload.kmEnd,
      version: closed.version,
      via: 'sync',
      mutation_id: mutation.id,
    },
  });
  return result(mutation, 'applied', { version: closed.version });
}

async function applyMutation(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  mutation: SyncMutation,
): Promise<SyncOpResult> {
  try {
    if (mutation.type === 'trip.create') {
      return await applyCreate(sql, encKeys, user, mutation);
    }
    if (mutation.type === 'trip.update') {
      return await applyUpdate(sql, encKeys, user, mutation);
    }
    return await applyClose(sql, encKeys, user, mutation);
  } catch (error) {
    if (error instanceof AppError && error.status >= 400 && error.status < 500) {
      // Per-operation outcome: authorization → rejected, the rest → conflict.
      const status = error.status === 403 ? 'rejected' : 'conflict';
      const extra: { code?: string; detail?: string; currentVersion?: number } = {
        code: error.code,
        detail: error.detail,
      };
      if (error.code === 'VERSION_CONFLICT') {
        extra.currentVersion = (error as { currentVersion?: number }).currentVersion;
      }
      return result(mutation, status, extra);
    }
    throw error;
  }
}

export function registerSync(app: FastifyInstance, options: SyncRoutesOptions): void {
  const { config, sql } = options;
  const encKeys = config.appEncKeys;
  if (encKeys.length === 0) {
    throw new Error('sync module requires APP_ENC_KEYS');
  }

  const writeRate = rateLimitPreHandler(createRateLimiter(options.writeRate ?? WRITE_RATE_DEFAULT));

  app.post(
    '/api/v1/sync',
    { preHandler: [authGuard(sql), roleGuard('driver'), writeRate] },
    async (request) => {
      const user = requireUser(request);
      const input = parseBody(syncRequestSchema, request.body);

      const keys = new Set<string>();
      for (const mutation of input.mutations) {
        if (keys.has(mutation.id)) {
          throw new AppError({
            code: 'VALIDATION_ERROR',
            status: 400,
            title: 'Bad Request',
            detail: `duplicate mutation id ${mutation.id} in the batch`,
          });
        }
        keys.add(mutation.id);
      }

      const results: SyncOpResult[] = [];
      for (const mutation of input.mutations) {
        results.push(await applyMutation(sql, encKeys, user, mutation));
      }
      return { results };
    },
  );
}

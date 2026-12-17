/**
 * T-105 · trip routes (TDD §8, ADR-007): a driver opens, edits, closes and
 * queries their own trips; admins query every trip. All mutating requests
 * pass the app-wide CSRF guard and a per-IP write rate limit; relevant
 * writes leave an `audit_log` row (TDD §8).
 */
import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';
import { z } from 'zod';

import type { EncKey } from '../core/config';
import {
  assertOwnership,
  authGuard,
  requireUser,
  roleGuard,
  writeAudit,
  type AuthUser,
} from '../auth';
import {
  createRateLimiter,
  rateLimitPreHandler,
  type RateLimiterOptions,
} from '../auth/rate-limit';
import type { AppConfig } from '../core/config';
import { AppError } from '../core/errors';
import { isoDateSchema } from '@buskplu/schema';

import { contentOfCommand, contentOfTrip, contentsEqual } from './content';
import {
  closeTripInputSchema,
  createTripInputSchema,
  parseBody,
  updateTripInputSchema,
  type TripDto,
  type UpdateTripInput,
} from './contracts';
import {
  closeTrip,
  createCommandOf,
  createTrip,
  listTrips,
  loadTrip,
  resolveClientForDriver,
  updateTrip,
  validateStoresBelongToClient,
  validateTruckExists,
  type UpdateTripPatch,
} from './repository';

const WRITE_RATE_DEFAULT: RateLimiterOptions = { windowMs: 60_000, max: 120 };

/** Same validation the uuid primary keys apply in the database. */
const UUID_SCHEMA = z.uuid();
const ISO_DATE_SCHEMA = isoDateSchema;

export interface TripsRoutesOptions {
  readonly config: AppConfig;
  readonly sql: Sql;
  /** Per-IP budget for the mutating trip routes (TDD §6). */
  readonly writeRate?: RateLimiterOptions;
}

function validationError(detail: string): AppError {
  return new AppError({ code: 'VALIDATION_ERROR', status: 400, title: 'Bad Request', detail });
}

function notFound(): AppError {
  return new AppError({
    code: 'NOT_FOUND',
    status: 404,
    title: 'Not Found',
    detail: 'Trip not found',
  });
}

/** Same answer for malformed and unknown ids: never a 500 from the database. */
function requireValidTripId(id: string): string {
  if (!UUID_SCHEMA.safeParse(id).success) {
    throw notFound();
  }
  return id;
}

/**
 * Applies the validated patch with optimistic concurrency and audits it.
 * Shared by the PATCH route and the sync module (which adds the outbox
 * `mutation_id` to the audit diff as the idempotency ledger).
 */
export async function applyTripUpdate(
  sql: Sql,
  encKeys: readonly EncKey[],
  user: AuthUser,
  tripId: string,
  input: UpdateTripInput,
  extraAuditDiff: Record<string, unknown> = {},
): Promise<TripDto> {
  const current = await loadTrip(sql, encKeys, tripId);
  if (current === null) {
    throw notFound();
  }
  assertOwnership(user, current.driverId, 'trip');

  const patch: UpdateTripPatch = input;
  if (patch.truckId !== undefined) {
    await validateTruckExists(sql, patch.truckId);
  }
  if (patch.stops !== undefined) {
    await validateStoresBelongToClient(
      sql,
      current.clientId,
      patch.stops.map((stop) => stop.storeId),
    );
  }

  const updated = await updateTrip(sql, encKeys, tripId, input.version, patch);
  await writeAudit(sql, {
    actorId: user.id,
    action: 'trip.updated',
    entity: 'trip',
    entityId: tripId,
    diff: {
      version: updated.version,
      fields: Object.keys(input).filter((key) => key !== 'version'),
      ...extraAuditDiff,
    },
  });
  return updated;
}

export function registerTrips(app: FastifyInstance, options: TripsRoutesOptions): void {
  const { config, sql } = options;
  const encKeys = config.appEncKeys;
  if (encKeys.length === 0) {
    throw new Error('trips module requires APP_ENC_KEYS');
  }

  const authenticated = authGuard(sql);
  const driverOnly = roleGuard('driver');
  const driverOrAdmin = roleGuard('driver', 'admin');
  const writeRate = rateLimitPreHandler(createRateLimiter(options.writeRate ?? WRITE_RATE_DEFAULT));

  app.post(
    '/api/v1/trips',
    { preHandler: [authenticated, driverOnly, writeRate] },
    async (request, reply) => {
      const user = requireUser(request);
      const input = parseBody(createTripInputSchema, request.body);

      // Idempotent replay (TDD §5.3): a create for an existing id returns the
      // stored trip when the content matches; anything else is a conflict.
      const existing = await loadTrip(sql, encKeys, input.id);
      if (existing !== null) {
        if (existing.driverId !== user.id) {
          // Never disclose another driver's trip to the caller.
          throw new AppError({
            code: 'TRIP_ID_CONFLICT',
            status: 403,
            title: 'Conflict',
            detail: 'Trip id already in use',
          });
        }
        const target = createCommandOf(input, input.clientId ?? existing.clientId, user.id);
        if (contentsEqual(contentOfTrip(existing), contentOfCommand(target))) {
          return reply.status(200).send(existing);
        }
        throw new AppError({
          code: 'TRIP_EXISTS',
          status: 409,
          title: 'Conflict',
          detail: 'A different trip already uses this id',
        });
      }

      const clientId = await resolveClientForDriver(sql, user, input.clientId);
      await validateTruckExists(sql, input.truckId);
      await validateStoresBelongToClient(
        sql,
        clientId,
        input.stops.map((stop) => stop.storeId),
      );

      await createTrip(sql, encKeys, createCommandOf(input, clientId, user.id));
      await writeAudit(sql, {
        actorId: user.id,
        action: 'trip.created',
        entity: 'trip',
        entityId: input.id,
        diff: { km_start: input.kmStart, stops: input.stops.length },
      });

      const stored = await loadTrip(sql, encKeys, input.id);
      if (stored === null) {
        throw new Error(`trip ${input.id} vanished right after creation`);
      }
      return reply.status(201).send(stored);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/trips/:id',
    { preHandler: [authenticated, roleGuard('driver'), writeRate] },
    async (request) => {
      const user = requireUser(request);
      const tripId = requireValidTripId(request.params.id);
      const input = parseBody(updateTripInputSchema, request.body);
      return applyTripUpdate(sql, encKeys, user, tripId, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/trips/:id/close',
    { preHandler: [authenticated, driverOnly, writeRate] },
    async (request) => {
      const user = requireUser(request);
      const tripId = requireValidTripId(request.params.id);
      const input = parseBody(closeTripInputSchema, request.body);

      const current = await loadTrip(sql, encKeys, tripId);
      if (current === null) {
        throw notFound();
      }
      assertOwnership(user, current.driverId, 'trip');

      const closed = await closeTrip(sql, encKeys, tripId, input.kmEnd);
      await writeAudit(sql, {
        actorId: user.id,
        action: 'trip.closed',
        entity: 'trip',
        entityId: tripId,
        diff: { km_end: input.kmEnd, version: closed.version },
      });
      return closed;
    },
  );

  app.get('/api/v1/trips', { preHandler: [authenticated, driverOrAdmin] }, async (request) => {
    const user = requireUser(request);
    const query = request.query as Record<string, string | undefined>;

    const driverFilter = query['driver'];
    if (driverFilter !== undefined && !UUID_SCHEMA.safeParse(driverFilter).success) {
      throw validationError('query parameter driver must be a uuid');
    }
    const from = query['from'];
    if (from !== undefined && !ISO_DATE_SCHEMA.safeParse(from).success) {
      throw validationError('query parameter from must be a YYYY-MM-DD date');
    }
    const to = query['to'];
    if (to !== undefined && !ISO_DATE_SCHEMA.safeParse(to).success) {
      throw validationError('query parameter to must be a YYYY-MM-DD date');
    }

    // A driver only ever sees their own trips (TDD §8); asking for another
    // driver id is a denial, not a silent scoping.
    let driverId: string | null;
    if (user.role === 'admin') {
      driverId = driverFilter ?? null;
    } else {
      if (driverFilter !== undefined && driverFilter !== user.id) {
        throw new AppError({
          code: 'FORBIDDEN',
          status: 403,
          title: 'Forbidden',
          detail: 'Drivers only see their own trips',
        });
      }
      driverId = user.id;
    }

    return listTrips(sql, encKeys, { driverId, from: from ?? null, to: to ?? null });
  });
}

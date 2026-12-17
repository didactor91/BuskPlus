/**
 * T-200 · admin routes (TDD §8): `POST/PATCH/DELETE` on `/stores`,
 * `/facilities`, `/trucks`, `/clients`, `/users` (admin only) plus
 * `POST /refuels` and `GET /refuels` (driver and admin, with ownership
 * checks). All mutating requests pass the app-wide CSRF guard and a per-IP
 * write rate limit; every relevant write leaves an `audit_log` row.
 */
import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';

import { authGuard, requireUser, roleGuard, writeAudit } from '../auth';
import {
  createRateLimiter,
  rateLimitPreHandler,
  type RateLimiterOptions,
} from '../auth/rate-limit';
import type { AppConfig } from '../core/config';
import { AppError } from '../core/errors';
import { isoDateSchema } from '@buskplu/schema';

import {
  UUID_SCHEMA,
  createClientInputSchema,
  createFacilityInputSchema,
  createRefuelInputSchema,
  createStoreInputSchema,
  createTruckInputSchema,
  createUserInputSchema,
  parseBody,
  parseListQuery,
  updateClientInputSchema,
  updateFacilityInputSchema,
  updateStoreInputSchema,
  updateTruckInputSchema,
  updateUserInputSchema,
} from './contracts';
import * as repo from './repository';

const WRITE_RATE_DEFAULT: RateLimiterOptions = { windowMs: 60_000, max: 120 };

export interface AdminRoutesOptions {
  readonly config: AppConfig;
  readonly sql: Sql;
  /** Per-IP budget for the admin write routes (TDD §6). */
  readonly writeRate?: RateLimiterOptions;
}

/** Same answer for malformed and unknown ids: never a 500 from the database. */
function requireValidId(id: string, entity: string): string {
  if (!UUID_SCHEMA.safeParse(id).success) {
    throw new AppError({
      code: 'NOT_FOUND',
      status: 404,
      title: 'Not Found',
      detail: `${entity} not found`,
    });
  }
  return id;
}

function validationError(detail: string): AppError {
  return new AppError({ code: 'VALIDATION_ERROR', status: 400, title: 'Bad Request', detail });
}

export function registerAdmin(app: FastifyInstance, options: AdminRoutesOptions): void {
  const { config, sql } = options;
  const encKeys = config.appEncKeys;
  const bidxKey = config.appBidxKey;
  if (encKeys.length === 0 || bidxKey === undefined) {
    throw new Error('admin module requires APP_ENC_KEYS and APP_BIDX_KEY');
  }

  const adminOnly = [authGuard(sql), roleGuard('admin')];
  const writeRate = rateLimitPreHandler(createRateLimiter(options.writeRate ?? WRITE_RATE_DEFAULT));
  const adminWrite = [...adminOnly, writeRate];

  // --- admin list endpoints (T-210, read-only, admin only) -----------------------

  app.get('/api/v1/admin/clients', { preHandler: adminOnly }, async (request) =>
    repo.listClients(sql, parseListQuery(request.query)),
  );

  app.get('/api/v1/admin/trucks', { preHandler: adminOnly }, async (request) =>
    repo.listTrucks(sql, parseListQuery(request.query)),
  );

  app.get('/api/v1/admin/users', { preHandler: adminOnly }, async (request) =>
    repo.listUsers(sql, encKeys, parseListQuery(request.query)),
  );

  app.get('/api/v1/admin/stores', { preHandler: adminOnly }, async (request) =>
    repo.listStores(sql, parseListQuery(request.query)),
  );

  app.get('/api/v1/admin/facilities', { preHandler: adminOnly }, async (request) =>
    repo.listFacilities(sql, parseListQuery(request.query)),
  );

  app.get('/api/v1/admin/refuels', { preHandler: adminOnly }, async (request) => {
    const raw = request.query as Record<string, string | undefined>;
    const driverFilter = raw['driver'];
    if (driverFilter !== undefined && !UUID_SCHEMA.safeParse(driverFilter).success) {
      throw validationError('query parameter driver must be a uuid');
    }
    const from = raw['from'];
    if (from !== undefined && !isoDateSchema.safeParse(from).success) {
      throw validationError('query parameter from must be a YYYY-MM-DD date');
    }
    const to = raw['to'];
    if (to !== undefined && !isoDateSchema.safeParse(to).success) {
      throw validationError('query parameter to must be a YYYY-MM-DD date');
    }
    const base = parseListQuery(request.query);
    return repo.listAdminRefuels(sql, {
      driverId: driverFilter ?? null,
      from: from ?? null,
      to: to ?? null,
      limit: base.limit,
      offset: base.offset,
    });
  });

  // --- clients -------------------------------------------------------------------

  app.post('/api/v1/clients', { preHandler: adminWrite }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createClientInputSchema, request.body);
    const client = await sql.begin(async (tx) => {
      const client = await repo.createClient(tx, input);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'client.created',
        entity: 'client',
        entityId: client.id,
        diff: { name: client.name },
      });
      return client;
    });
    return reply.status(201).send(client);
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/clients/:id',
    { preHandler: adminWrite },
    async (request) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Client');
      const input = parseBody(updateClientInputSchema, request.body);
      const client = await sql.begin(async (tx) => {
        const client = await repo.updateClient(tx, id, input);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'client.updated',
          entity: 'client',
          entityId: client.id,
          diff: { name: client.name },
        });
        return client;
      });
      return client;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/clients/:id',
    { preHandler: adminWrite },
    async (request, reply) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Client');
      await sql.begin(async (tx) => {
        await repo.deleteClient(tx, id);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'client.deleted',
          entity: 'client',
          entityId: id,
        });
      });
      return reply.status(204).send();
    },
  );

  // --- trucks ----------------------------------------------------------------------

  app.post('/api/v1/trucks', { preHandler: adminWrite }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createTruckInputSchema, request.body);
    const truck = await sql.begin(async (tx) => {
      const truck = await repo.createTruck(tx, input);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'truck.created',
        entity: 'truck',
        entityId: truck.id,
        diff: { plate: truck.plate, alias: truck.alias, active: truck.active },
      });
      return truck;
    });
    return reply.status(201).send(truck);
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/trucks/:id',
    { preHandler: adminWrite },
    async (request) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Truck');
      const input = parseBody(updateTruckInputSchema, request.body);
      const truck = await sql.begin(async (tx) => {
        const truck = await repo.updateTruck(tx, id, input);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'truck.updated',
          entity: 'truck',
          entityId: truck.id,
          diff: Object.keys(input),
        });
        return truck;
      });
      return truck;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/trucks/:id',
    { preHandler: adminWrite },
    async (request, reply) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Truck');
      await sql.begin(async (tx) => {
        await repo.deleteTruck(tx, id);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'truck.deleted',
          entity: 'truck',
          entityId: id,
        });
      });
      return reply.status(204).send();
    },
  );

  // --- users -----------------------------------------------------------------------

  app.post('/api/v1/users', { preHandler: adminWrite }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createUserInputSchema, request.body);
    if (input.defaultTruckId !== null) {
      await repo.assertTruckExists(sql, input.defaultTruckId);
    }
    if (input.defaultClientId !== null) {
      await repo.assertClientExists(sql, input.defaultClientId);
    }
    await repo.assertClientsExist(sql, input.clientIds);
    const created = await sql.begin(async (tx) => {
      const created = await repo.createUser(tx, encKeys, bidxKey, input);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'user.created',
        entity: 'user',
        entityId: created.id,
        diff: {
          role: created.role,
          name: created.name,
          // No plaintext email: audit_log is not encrypted at rest (TDD §9).
          clientIds: created.clientIds,
          active: created.active,
        },
      });
      return created;
    });
    return reply.status(201).send(created);
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/users/:id',
    { preHandler: adminWrite },
    async (request) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'User');
      const input = parseBody(updateUserInputSchema, request.body);
      if (input.defaultTruckId !== undefined && input.defaultTruckId !== null) {
        await repo.assertTruckExists(sql, input.defaultTruckId);
      }
      if (input.defaultClientId !== undefined && input.defaultClientId !== null) {
        await repo.assertClientExists(sql, input.defaultClientId);
      }
      if (input.clientIds !== undefined) {
        await repo.assertClientsExist(sql, input.clientIds);
      }
      const updated = await sql.begin(async (tx) => {
        const updated = await repo.updateUser(tx, encKeys, bidxKey, id, input);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'user.updated',
          entity: 'user',
          entityId: updated.id,
          // The audit diff never carries plaintext passwords.
          diff: Object.keys(input).filter((key) => key !== 'password'),
        });
        return updated;
      });
      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/users/:id',
    { preHandler: adminWrite },
    async (request, reply) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'User');
      await sql.begin(async (tx) => {
        await repo.deleteUser(tx, id);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'user.deleted',
          entity: 'user',
          entityId: id,
        });
      });
      return reply.status(204).send();
    },
  );

  // --- stores ------------------------------------------------------------------------

  app.post('/api/v1/stores', { preHandler: adminWrite }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createStoreInputSchema, request.body);
    await repo.assertClientExists(sql, input.clientId);
    const store = await sql.begin(async (tx) => {
      const store = await repo.createStore(tx, input);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'store.created',
        entity: 'store',
        entityId: store.id,
        diff: { clientId: store.clientId, shopCode: store.shopCode, name: store.name },
      });
      return store;
    });
    return reply.status(201).send(store);
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/stores/:id',
    { preHandler: adminWrite },
    async (request) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Store');
      const input = parseBody(updateStoreInputSchema, request.body);
      const store = await sql.begin(async (tx) => {
        const store = await repo.updateStore(tx, id, input);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'store.updated',
          entity: 'store',
          entityId: store.id,
          diff: Object.keys(input),
        });
        return store;
      });
      return store;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/stores/:id',
    { preHandler: adminWrite },
    async (request, reply) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Store');
      await sql.begin(async (tx) => {
        await repo.deleteStore(tx, id);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'store.deleted',
          entity: 'store',
          entityId: id,
        });
      });
      return reply.status(204).send();
    },
  );

  // --- facilities with docks -----------------------------------------------------------

  app.post('/api/v1/facilities', { preHandler: adminWrite }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createFacilityInputSchema, request.body);
    await repo.assertClientExists(sql, input.clientId);
    const facility = await sql.begin(async (tx) => {
      const facility = await repo.createFacility(tx, input);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'facility.created',
        entity: 'facility',
        entityId: facility.id,
        diff: { clientId: facility.clientId, name: facility.name, entry: facility.entry },
      });
      return facility;
    });
    return reply.status(201).send(facility);
  });

  app.patch<{ Params: { id: string } }>(
    '/api/v1/facilities/:id',
    { preHandler: adminWrite },
    async (request) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Facility');
      const input = parseBody(updateFacilityInputSchema, request.body);
      const facility = await sql.begin(async (tx) => {
        const facility = await repo.updateFacility(tx, id, input);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'facility.updated',
          entity: 'facility',
          entityId: facility.id,
          diff: Object.keys(input),
        });
        return facility;
      });
      return facility;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/facilities/:id',
    { preHandler: adminWrite },
    async (request, reply) => {
      const user = requireUser(request);
      const id = requireValidId(request.params.id, 'Facility');
      await sql.begin(async (tx) => {
        await repo.deleteFacility(tx, id);
        await writeAudit(tx, {
          actorId: user.id,
          action: 'facility.deleted',
          entity: 'facility',
          entityId: id,
        });
      });
      return reply.status(204).send();
    },
  );

  // --- refuels (driver own, admin all) ---------------------------------------------------

  const refuelGuards = [authGuard(sql), roleGuard('driver', 'admin'), writeRate];

  app.post('/api/v1/refuels', { preHandler: refuelGuards }, async (request, reply) => {
    const user = requireUser(request);
    const input = parseBody(createRefuelInputSchema, request.body);
    await repo.assertTruckExists(sql, input.truckId);

    // Ownership (TDD §8): a driver always creates their own refuel; only an
    // admin may act on behalf of another driver.
    let driverId = user.id;
    if (input.driverId !== undefined && input.driverId !== user.id) {
      if (user.role !== 'admin') {
        throw new AppError({
          code: 'FORBIDDEN',
          status: 403,
          title: 'Forbidden',
          detail: 'Drivers only create their own refuels',
        });
      }
      driverId = input.driverId;
    }

    const refuel = await sql.begin(async (tx) => {
      const refuel = await repo.createRefuel(tx, input, driverId);
      await writeAudit(tx, {
        actorId: user.id,
        action: 'refuel.created',
        entity: 'refuel',
        entityId: refuel.id,
        diff: {
          driver_id: refuel.driverId,
          truck_id: refuel.truckId,
          refuel_date: refuel.refuelDate,
          km: refuel.km,
          liters: refuel.liters,
        },
      });
      return refuel;
    });
    return reply.status(201).send(refuel);
  });

  app.get(
    '/api/v1/refuels',
    { preHandler: [authGuard(sql), roleGuard('driver', 'admin')] },
    async (request) => {
      const user = requireUser(request);
      const query = request.query as Record<string, string | undefined>;

      const driverFilter = query['driver'];
      if (driverFilter !== undefined && !UUID_SCHEMA.safeParse(driverFilter).success) {
        throw validationError('query parameter driver must be a uuid');
      }
      const from = query['from'];
      if (from !== undefined && !isoDateSchema.safeParse(from).success) {
        throw validationError('query parameter from must be a YYYY-MM-DD date');
      }
      const to = query['to'];
      if (to !== undefined && !isoDateSchema.safeParse(to).success) {
        throw validationError('query parameter to must be a YYYY-MM-DD date');
      }

      // A driver only ever sees their own refuels (TDD §8); asking for another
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
            detail: 'Drivers only see their own refuels',
          });
        }
        driverId = user.id;
      }

      return repo.listRefuels(sql, { driverId, from: from ?? null, to: to ?? null });
    },
  );
}

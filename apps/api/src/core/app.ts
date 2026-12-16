/**
 * App factory (TDD §6): Fastify with structured pino logging and a generated
 * `request_id` per request, §9 baseline security headers, healthz/readyz and a
 * single error handler that serializes every failure as
 * `application/problem+json` with a stable `code`.
 */
import { randomUUID } from 'node:crypto';

import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Sql } from 'postgres';
import type { Logger } from 'pino';
import { appErrorSchema } from '@buskplu/schema';

import { registerCatalog } from '../catalog';
import { registerAuth, type AuthRoutesOptions } from '../auth';
import { registerAdmin, type AdminRoutesOptions } from '../admin';
import { registerPlans, type PlansRoutesOptions } from '../plans';
import { registerSync, type SyncRoutesOptions } from '../sync';
import { registerTrips, type TripsRoutesOptions } from '../trips';
import type { AppConfig } from './config';
import { registerHealthRoutes } from './health';
import { toProblemDocument } from './problem';
import { createReadinessRegistry, type ReadinessRegistry } from './readiness';

declare module 'fastify' {
  interface FastifyInstance {
    readiness: ReadinessRegistry;
  }
}

export interface AppOptions {
  readonly logger?: Logger;
  readonly readiness?: ReadinessRegistry;
  /** Postgres connection enabling the auth (T-102), admin (T-200), catalog
   * (T-103) and plan/trip/sync (T-105) modules; absent in lightweight apps/tests. */
  readonly sql?: Sql;
  /** Overrides for the auth module (rate limit budgets, session TTL, …). */
  readonly auth?: Partial<AuthRoutesOptions>;
  /** Overrides for the T-200 admin module (rate limit budgets). */
  readonly admin?: Partial<AdminRoutesOptions>;
  /** Overrides for the T-105 write modules (rate limit budgets). */
  readonly plans?: Partial<PlansRoutesOptions>;
  readonly trips?: Partial<TripsRoutesOptions>;
  readonly sync?: Partial<SyncRoutesOptions>;
}

/** Baseline security headers for API JSON (TDD §9). HSTS/TLS is Caddy's job. */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export function buildApp(config: AppConfig, options: AppOptions = {}): FastifyInstance {
  const readiness = options.readiness ?? createReadinessRegistry();

  // Fastify 5 takes a pre-built pino logger via `loggerInstance`; without one
  // it builds its own from the validated config (child loggers carry reqId).
  const loggerOptions: Pick<FastifyServerOptions, 'logger' | 'loggerInstance'> = options.logger
    ? { loggerInstance: options.logger }
    : {
        logger: {
          level: config.logLevel,
          base: { service: 'buskplu-api', env: config.nodeEnv },
        },
      };

  const app = Fastify({
    ...loggerOptions,
    genReqId: () => randomUUID(),
    bodyLimit: 1_048_576,
    // Caddy reverse proxy runs on loopback/private network: trust those
    // peers so request.ip is the client address for rate limiting (TDD §9).
    trustProxy: 'loopback,uniquelocal',
  });

  app.decorate('readiness', readiness);

  app.addHook('onRequest', async (_request, reply) => {
    for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
      reply.header(header, value);
    }
    reply.header('X-Request-Id', _request.id);
  });

  registerHealthRoutes(app, { readiness });

  // Auth (T-102), catalog (T-103) and the plan/trip/sync modules (T-105):
  // only wired when a database connection is provided, so lightweight apps
  // and the existing tests stay unchanged.
  if (options.sql !== undefined) {
    registerAuth(app, { ...options.auth, config, sql: options.sql });
    registerAdmin(app, { ...options.admin, config, sql: options.sql });
    registerCatalog(app, { sql: options.sql });
    registerPlans(app, { ...options.plans, sql: options.sql });
    registerTrips(app, { ...options.trips, config, sql: options.sql });
    registerSync(app, { ...options.sync, config, sql: options.sql });
  }

  app.setErrorHandler((error, request, reply) => {
    const problem = toProblemDocument(error, request.id);
    request.log.error({ err: error, request_id: request.id }, 'request failed');
    const parsed = appErrorSchema.safeParse(problem);
    if (!parsed.success) {
      reply
        .status(500)
        .type('application/problem+json')
        .send({
          type: 'about:blank',
          title: 'Internal Server Error',
          status: 500,
          code: 'INTERNAL_ERROR',
        });
      return;
    }
    reply.status(parsed.data.status).type('application/problem+json').send(parsed.data);
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).type('application/problem+json').send({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      code: 'NOT_FOUND',
      request_id: request.id,
    });
  });

  return app;
}

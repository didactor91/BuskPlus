/**
 * Health routes (TDD §11): liveness (`/healthz`) and readiness (`/readyz`)
 * with a pluggable readiness registry. A failing check yields a 503
 * `application/problem+json` document with the per-check detail as an
 * RFC 9457 extension member.
 */
import type { FastifyInstance } from 'fastify';

import { statusTitle } from './errors';
import type { ReadinessRegistry } from './readiness';

export interface HealthRoutesOptions {
  readonly readiness: ReadinessRegistry;
}

export function registerHealthRoutes(app: FastifyInstance, options: HealthRoutesOptions): void {
  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/readyz', async (_request, reply) => {
    const report = await options.readiness.run();
    if (report.ok) {
      return reply.status(200).send({ status: 'ok', checks: report.checks });
    }

    const failing = Object.entries(report.checks)
      .filter(([, result]) => result.status === 'unavailable')
      .map(([name]) => name);

    return reply
      .status(503)
      .type('application/problem+json')
      .send({
        type: 'about:blank',
        title: statusTitle(503),
        status: 503,
        code: 'NOT_READY',
        detail: `Readiness checks failing: ${failing.join(', ')}`,
        checks: report.checks,
      });
  });
}

/**
 * T-105 · plan template routes (TDD §8): `GET/POST/PATCH /plan-templates`
 * for admin+employee. Employees are scoped to their own clients via
 * `user_clients`; a template of another client answers like an unknown one
 * (404, no existence leak, like the catalog module). Relevant writes leave
 * an `audit_log` row.
 */
import type { FastifyInstance } from 'fastify';
import type { Sql } from 'postgres';
import { z } from 'zod';

import { writeAudit } from '../auth';
import { authGuard, requireUser, roleGuard } from '../auth';
import {
  createRateLimiter,
  rateLimitPreHandler,
  type RateLimiterOptions,
} from '../auth/rate-limit';
import { AppError } from '../core/errors';

import { parseBody } from '../trips/contracts';

import { createTemplateInputSchema, patchTemplateInputSchema } from './contracts';
import { createTemplate, listTemplates, loadTemplate, updateTemplate } from './repository';

const WRITE_RATE_DEFAULT: RateLimiterOptions = { windowMs: 60_000, max: 120 };

/** Same validation the uuid primary keys apply in the database. */
const UUID_SCHEMA = z.uuid();

export interface PlansRoutesOptions {
  readonly sql: Sql;
  /** Per-IP budget for the mutating template routes (TDD §6). */
  readonly writeRate?: RateLimiterOptions;
}

function notFound(): AppError {
  return new AppError({
    code: 'NOT_FOUND',
    status: 404,
    title: 'Not Found',
    detail: 'Plan template not found',
  });
}

/** Client ids of the user (admin passes `null` = unrestricted). */
async function clientScope(
  sql: Sql,
  userId: string,
  role: string,
): Promise<readonly string[] | null> {
  if (role === 'admin') {
    return null;
  }
  const rows = await sql<
    { client_id: string }[]
  >`SELECT client_id FROM user_clients WHERE user_id = ${userId} ORDER BY client_id`;
  return rows.map((row) => row.client_id);
}

export function registerPlans(app: FastifyInstance, options: PlansRoutesOptions): void {
  const { sql } = options;
  const authenticated = authGuard(sql);
  const plannerRole = roleGuard('admin', 'employee');
  const writeRate = rateLimitPreHandler(createRateLimiter(options.writeRate ?? WRITE_RATE_DEFAULT));

  app.get(
    '/api/v1/plan-templates',
    { preHandler: [authenticated, plannerRole] },
    async (request) => {
      const user = requireUser(request);
      return listTemplates(sql, await clientScope(sql, user.id, user.role));
    },
  );

  app.post(
    '/api/v1/plan-templates',
    { preHandler: [authenticated, plannerRole, writeRate] },
    async (request, reply) => {
      const user = requireUser(request);
      const input = parseBody(createTemplateInputSchema, request.body);

      if (user.role !== 'admin') {
        const members = await clientScope(sql, user.id, user.role);
        if (members === null || !members.includes(input.clientId)) {
          throw new AppError({
            code: 'FORBIDDEN',
            status: 403,
            title: 'Forbidden',
            detail: 'You do not belong to this client',
          });
        }
      }

      const created = await createTemplate(sql, input);
      await writeAudit(sql, {
        actorId: user.id,
        action: 'plan_template.created',
        entity: 'plan_template',
        entityId: created.id,
        diff: { client_id: created.clientId, trips: created.trips.length },
      });
      return reply.status(201).send(created);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/plan-templates/:id',
    { preHandler: [authenticated, plannerRole, writeRate] },
    async (request) => {
      const user = requireUser(request);
      const templateId = request.params.id;
      if (!UUID_SCHEMA.safeParse(templateId).success) {
        // Same answer for malformed and unknown ids: no existence leak.
        throw notFound();
      }
      const input = parseBody(patchTemplateInputSchema, request.body);

      const existing = await loadTemplate(sql, templateId);
      if (existing === null) {
        throw notFound();
      }
      if (
        user.role !== 'admin' &&
        !(await clientScope(sql, user.id, user.role))?.includes(existing.clientId)
      ) {
        throw notFound();
      }

      const updated = await updateTemplate(sql, templateId, input);
      if (updated === null) {
        throw notFound();
      }
      await writeAudit(sql, {
        actorId: user.id,
        action: 'plan_template.updated',
        entity: 'plan_template',
        entityId: templateId,
        diff: { fields: Object.keys(input) },
      });
      return updated;
    },
  );
}

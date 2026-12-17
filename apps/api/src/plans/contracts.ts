/**
 * T-105 · plan template contracts (TDD §7 `plan_templates`/`plan_trips`/
 * `plan_stops`, §8): request payload schemas for the weekly templates.
 *
 * Unlike trips, template ids are server-generated (the columns carry
 * `DEFAULT gen_random_uuid()`); clients send ordered trips and stops and the
 * positions are derived from the array order, per `weekday`+`shift` group.
 */
import { z } from 'zod';
import { loadTypeSchema, shiftSchema, tripKindSchema, weekdaySchema } from '@buskplu/schema';

const nameMax = z.string().min(1).max(120);

export const planStopInputSchema = z
  .object({
    storeId: z.uuid(),
    types: z.array(loadTypeSchema).max(5).default([]),
  })
  .strict();
export type PlanStopInput = z.infer<typeof planStopInputSchema>;

export const planTripInputSchema = z
  .object({
    weekday: weekdaySchema,
    shift: shiftSchema,
    kind: tripKindSchema.default('ruta'),
    loadLabel: z.string().min(1).max(100).nullable().default(null),
    stops: z.array(planStopInputSchema).max(200).default([]),
  })
  .strict();
export type PlanTripInput = z.infer<typeof planTripInputSchema>;

export const createTemplateInputSchema = z
  .object({
    clientId: z.uuid(),
    truckId: z.uuid().nullable().default(null),
    name: nameMax,
    routeNo: z.number().int().min(0).nullable().default(null),
    trips: z.array(planTripInputSchema).max(500).default([]),
  })
  .strict();
export type CreateTemplateInput = z.infer<typeof createTemplateInputSchema>;

/** PATCH: absent fields stay unchanged; `trips`, when present, replaces all. */
export const patchTemplateInputSchema = z
  .object({
    truckId: z.uuid().nullable().optional(),
    name: nameMax.optional(),
    routeNo: z.number().int().min(0).nullable().optional(),
    trips: z.array(planTripInputSchema).max(500).optional(),
  })
  .strict()
  .check((ctx) => {
    if (Object.keys(ctx.value).length === 0) {
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        path: [],
        message: 'the patch must contain at least one field',
      });
    }
  });
export type PatchTemplateInput = z.infer<typeof patchTemplateInputSchema>;

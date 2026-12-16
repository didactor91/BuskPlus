/**
 * Plan aggregate: the weekly template (TDD §7 `plan_templates` + `plan_trips`
 * + `plan_stops`, RFC FR-D3). Weekdays run 1 (Monday) to 6 (Saturday) and
 * shifts are M (morning) or T (afternoon); loading the day creates a trip.
 */
import { z } from 'zod';
import { loadTypeSchema, shiftSchema, tripKindSchema } from './trip';

export const weekdaySchema = z.number().int().min(1).max(6);
export type Weekday = z.infer<typeof weekdaySchema>;

export const planStopSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int().min(0),
    storeId: z.uuid(),
    types: z.array(loadTypeSchema).default([]),
  })
  .check((ctx) => {
    const seen = new Set<string>();
    ctx.value.types.forEach((type, index) => {
      if (seen.has(type)) {
        ctx.issues.push({
          code: 'custom',
          input: type,
          path: ['types', index],
          message: `duplicate load type: ${type}`,
        });
      }
      seen.add(type);
    });
  });
export type PlanStop = z.infer<typeof planStopSchema>;

export const planTripSchema = z
  .object({
    id: z.uuid(),
    weekday: weekdaySchema,
    shift: shiftSchema, // NOT NULL in plan_trips (TDD §7)
    position: z.number().int().min(0),
    kind: tripKindSchema.default('ruta'),
    loadLabel: z.string().min(1).nullable(),
    stops: z.array(planStopSchema).default([]),
  })
  .check((ctx) => {
    ctx.value.stops.forEach((stop, index) => {
      if (stop.position !== index) {
        ctx.issues.push({
          code: 'custom',
          input: stop.position,
          path: ['stops', index, 'position'],
          message: `stop positions must be consecutive from 0; expected ${index}`,
        });
      }
    });
  });
export type PlanTrip = z.infer<typeof planTripSchema>;

export const planTemplateSchema = z.object({
  id: z.uuid(),
  clientId: z.uuid(),
  truckId: z.uuid().nullable(),
  name: z.string().min(1),
  routeNo: z.number().int().min(0).nullable(),
  trips: z.array(planTripSchema).default([]),
});
export type PlanTemplate = z.infer<typeof planTemplateSchema>;

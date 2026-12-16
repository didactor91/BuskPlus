/**
 * Trip aggregate (TDD §7 `trips` + `trip_stops`, RFC FR-D2 / FR-D7).
 *
 * Load types are the base set of 03-DOMAIN-PLANNER-SPEC §1 (S, V, C, P, RC).
 * The abbreviated tokens T (= S+V+C+P) and F (= P+V+C) are raw input only:
 * they are expanded to base types at parse time in `packages/domain`, never
 * inside contracts.
 *
 * Timestamps are RFC 3339 instants in UTC (Z suffix); dates are `YYYY-MM-DD`.
 * Nullable columns without a database default (shift, loadLabel, kmEnd,
 * closedAt) require an explicit null, mirroring TDD §7.
 */
import { z } from 'zod';

export const loadTypeSchema = z.enum(['S', 'V', 'C', 'P', 'RC']);
export type LoadType = z.infer<typeof loadTypeSchema>;

/** Raw abbreviation tokens accepted as input (spec §1); expand to base types in the domain. */
export const loadTypeTokenSchema = z.enum(['S', 'V', 'C', 'P', 'RC', 'T', 'F']);
export type LoadTypeToken = z.infer<typeof loadTypeTokenSchema>;

export const tripKindSchema = z.enum(['ruta', 'neveras', 'carros']);
export type TripKind = z.infer<typeof tripKindSchema>;

export const tripStatusSchema = z.enum(['open', 'closed']);
export type TripStatus = z.infer<typeof tripStatusSchema>;

export const shiftSchema = z.enum(['M', 'T']);
export type Shift = z.infer<typeof shiftSchema>;

export const isoDateSchema = z.iso.date();
export const isoDateTimeSchema = z.iso.datetime();

export const tripStopSchema = z
  .object({
    id: z.uuid(),
    position: z.number().int().min(0),
    storeId: z.uuid(),
    types: z.array(loadTypeSchema).default([]),
    carts: z.number().int().min(0).default(0),
    done: z.boolean().default(false),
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
export type TripStop = z.infer<typeof tripStopSchema>;

export const tripSchema = z
  .object({
    id: z.uuid(), // client-generated UUIDv7 for idempotent sync (TDD §5.3, §7)
    clientId: z.uuid(),
    driverId: z.uuid(),
    truckId: z.uuid(),
    tripDate: isoDateSchema,
    shift: shiftSchema.nullable(),
    kind: tripKindSchema.default('ruta'),
    loadLabel: z.string().min(1).nullable(),
    status: tripStatusSchema.default('open'),
    kmStart: z.number().int().min(0),
    kmEnd: z.number().int().min(0).nullable(),
    openedAt: isoDateTimeSchema,
    closedAt: isoDateTimeSchema.nullable(),
    version: z.number().int().min(1).default(1),
    stops: z.array(tripStopSchema).default([]),
  })
  .check((ctx) => {
    const trip = ctx.value;
    if (trip.kmEnd !== null && trip.kmEnd < trip.kmStart) {
      ctx.issues.push({
        code: 'custom',
        input: trip.kmEnd,
        path: ['kmEnd'],
        message: 'km_end must be greater than or equal to km_start',
      });
    }
    // TDD §7: CHECK ((status = 'closed') = (km_end IS NOT NULL))
    if ((trip.status === 'closed') !== (trip.kmEnd !== null)) {
      ctx.issues.push({
        code: 'custom',
        input: trip,
        path: ['kmEnd'],
        message: 'a closed trip must carry km_end and an open trip must not',
      });
    }
    if ((trip.status === 'closed') !== (trip.closedAt !== null)) {
      ctx.issues.push({
        code: 'custom',
        input: trip,
        path: ['closedAt'],
        message: 'a closed trip must carry closed_at and an open trip must not',
      });
    }
    trip.stops.forEach((stop, index) => {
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
export type Trip = z.infer<typeof tripSchema>;

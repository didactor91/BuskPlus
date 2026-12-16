/**
 * T-105 · trip contracts for the API boundary (TDD §7, §8): request payload
 * schemas and the response DTO shape.
 *
 * The core trip/stop contracts live in `@buskplu/schema`; the API maps
 * database rows onto them at the boundary. The client-side extensions the
 * platform needs beyond that contract (decrypted `note`, per-stop `docks`)
 * are layered on top of the parsed contract here.
 */
import { z } from 'zod';
import {
  isoDateSchema,
  loadTypeSchema,
  shiftSchema,
  tripKindSchema,
  tripSchema,
  tripStopSchema,
  type Trip,
  type TripStop,
} from '@buskplu/schema';
import { AppError } from '../core/errors';

/** Client-generated ids (TDD §5.3): UUIDv7 so outbox keys sort by time. */
const clientUuidSchema = z.uuidv7();

const dockCartsSchema = z.record(z.string().length(1), z.number().int().min(0));

export const tripStopInputSchema = z
  .object({
    id: clientUuidSchema,
    storeId: z.uuid(),
    types: z.array(loadTypeSchema).max(5).default([]),
    carts: z.number().int().min(0).max(1000).default(0),
    done: z.boolean().default(false),
    note: z.string().max(2000).nullable().default(null),
    docks: dockCartsSchema.default({}),
  })
  .strict()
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
export type TripStopInput = z.infer<typeof tripStopInputSchema>;

export const createTripInputSchema = z
  .object({
    // Client-generated UUIDv7 (TDD §5.3, §7): the primary key of `trips` has
    // no default, so the client owns it for idempotent retries.
    id: clientUuidSchema,
    clientId: z.uuid().optional(),
    truckId: z.uuid(),
    tripDate: isoDateSchema,
    shift: shiftSchema.nullable().default(null),
    kind: tripKindSchema.default('ruta'),
    loadLabel: z.string().min(1).max(100).nullable().default(null),
    kmStart: z.number().int().min(0),
    stops: z.array(tripStopInputSchema).max(200).default([]),
  })
  .strict();
export type CreateTripInput = z.infer<typeof createTripInputSchema>;

/**
 * PATCH /trips/:id payload (ADR-007): `version` is required and checked
 * against the stored version; a mismatch is a 409 conflict. Absent fields
 * stay unchanged; `stops`, when present, replace the whole stop list.
 */
export const updateTripInputSchema = z
  .object({
    version: z.number().int().min(1),
    truckId: z.uuid().optional(),
    tripDate: isoDateSchema.optional(),
    shift: shiftSchema.nullable().optional(),
    kind: tripKindSchema.optional(),
    loadLabel: z.string().min(1).max(100).nullable().optional(),
    kmStart: z.number().int().min(0).optional(),
    stops: z.array(tripStopInputSchema).max(200).optional(),
  })
  .strict();
export type UpdateTripInput = z.infer<typeof updateTripInputSchema>;

export const closeTripInputSchema = z.object({ kmEnd: z.number().int().min(0) }).strict();
export type CloseTripInput = z.infer<typeof closeTripInputSchema>;

/** A stop of the response DTO: the contract plus the note/docks extensions. */
export type TripStopDto = TripStop & {
  /** Decrypted stop note (`trip_stops.note_enc`, TDD §9); `null` when unset. */
  readonly note: string | null;
  /** Docks assigned to the stop: dock code → carts (`trip_stop_docks`). */
  readonly docks: Readonly<Record<string, number>>;
};

/** Response DTO: the `@buskplu/schema` trip contract plus stop extensions. */
export type TripDto = Omit<Trip, 'stops'> & { readonly stops: readonly TripStopDto[] };

export { tripSchema, tripStopSchema };

/** Human one-line summary of validation issues, like the auth module. */
function formatIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
    .join('; ');
}

/** Validates a request body, answering 400 `VALIDATION_ERROR` with every issue. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      status: 400,
      title: 'Bad Request',
      detail: formatIssues(parsed.error.issues),
    });
  }
  return parsed.data;
}

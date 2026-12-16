/**
 * T-200 · admin contracts for the API boundary (TDD §7, §8): request payload
 * schemas and DTOs for the admin CRUD of clients, trucks, users, stores,
 * facilities (with docks) and for the refuel routes.
 *
 * The store and facility shapes reuse the `@buskplu/schema` aggregates; the
 * client/truck/user/refuel contracts are defined here because
 * `packages/schema` does not carry aggregates for them yet.
 */
import { z } from 'zod';
import {
  facilitySchema,
  isoDateSchema,
  storeSchema,
  type Facility,
  type Store,
} from '@buskplu/schema';

import { ROLE_SCHEMA, type Role } from '../auth/user';
import { AppError } from '../core/errors';

/** Same validation the uuid primary keys apply in the database. */
const UUID_SCHEMA = z.uuid();

/** Client-generated refuel ids (like trips, TDD §5.3): UUIDv7. */
const clientUuidSchema = z.uuidv7();

export { UUID_SCHEMA, clientUuidSchema };

// --- clients -------------------------------------------------------------------

export const createClientInputSchema = z.object({ name: z.string().min(1).max(200) }).strict();
export type CreateClientInput = z.infer<typeof createClientInputSchema>;

export const updateClientInputSchema = z
  .object({ name: z.string().min(1).max(200).optional() })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'empty patch' });
export type UpdateClientInput = z.infer<typeof updateClientInputSchema>;

export interface ClientDto {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

// --- trucks ----------------------------------------------------------------------

export const createTruckInputSchema = z
  .object({
    plate: z.string().min(1).max(20),
    alias: z.string().min(1).max(100).nullable().default(null),
    active: z.boolean().default(true),
  })
  .strict();
export type CreateTruckInput = z.infer<typeof createTruckInputSchema>;

export const updateTruckInputSchema = z
  .object({
    plate: z.string().min(1).max(20).optional(),
    alias: z.string().min(1).max(100).nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'empty patch' });
export type UpdateTruckInput = z.infer<typeof updateTruckInputSchema>;

export interface TruckDto {
  readonly id: string;
  readonly plate: string;
  readonly alias: string | null;
  readonly active: boolean;
}

// --- users -----------------------------------------------------------------------

export const emailSchema = z.email().max(255);
export const passwordSchema = z.string().min(8).max(1024);

export const createUserInputSchema = z
  .object({
    role: ROLE_SCHEMA,
    name: z.string().min(1).max(200),
    email: emailSchema,
    password: passwordSchema,
    phone: z.string().min(3).max(32).nullable().default(null),
    dni: z.string().min(5).max(32).nullable().default(null),
    defaultTruckId: UUID_SCHEMA.nullable().default(null),
    defaultClientId: UUID_SCHEMA.nullable().default(null),
    /** `user_clients` rows created for the user (TDD §7). */
    clientIds: z.array(UUID_SCHEMA).max(50).default([]),
    active: z.boolean().default(true),
  })
  .strict();
export type CreateUserInput = z.infer<typeof createUserInputSchema>;

export const updateUserInputSchema = z
  .object({
    role: ROLE_SCHEMA.optional(),
    name: z.string().min(1).max(200).optional(),
    email: emailSchema.optional(),
    password: passwordSchema.optional(),
    phone: z.string().min(3).max(32).nullable().optional(),
    dni: z.string().min(5).max(32).nullable().optional(),
    defaultTruckId: UUID_SCHEMA.nullable().optional(),
    defaultClientId: UUID_SCHEMA.nullable().optional(),
    /** When present, replaces the whole `user_clients` set. */
    clientIds: z.array(UUID_SCHEMA).max(50).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'empty patch' });
export type UpdateUserInput = z.infer<typeof updateUserInputSchema>;

export interface UserDto {
  readonly id: string;
  readonly role: Role;
  readonly name: string;
  /** Decrypted email (TDD §9): only decrypted at the boundary of the response. */
  readonly email: string;
  readonly phone: string | null;
  readonly dni: string | null;
  readonly defaultTruckId: string | null;
  readonly defaultClientId: string | null;
  readonly clientIds: readonly string[];
  readonly active: boolean;
}

// --- stores (reuses the @buskplu/schema aggregate) ---------------------------------

export const createStoreInputSchema = z
  .object({
    clientId: UUID_SCHEMA,
    shopCode: storeSchema.shape.shopCode,
    name: z.string().min(1).max(200),
    address: z.string().min(1).max(300).nullable().default(null),
    city: z.string().min(1).max(100).nullable().default(null),
    lat: z.number().min(-90).max(90).nullable().default(null),
    lng: z.number().min(-180).max(180).nullable().default(null),
    phone: z.string().min(1).max(32).nullable().default(null),
    opening: z.string().min(1).max(100).nullable().default(null),
    hasWifi: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .strict();
export type CreateStoreInput = z.infer<typeof createStoreInputSchema>;

export const updateStoreInputSchema = z
  .object({
    shopCode: storeSchema.shape.shopCode.optional(),
    name: z.string().min(1).max(200).optional(),
    address: z.string().min(1).max(300).nullable().optional(),
    city: z.string().min(1).max(100).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    phone: z.string().min(1).max(32).nullable().optional(),
    opening: z.string().min(1).max(100).nullable().optional(),
    hasWifi: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'empty patch' });
export type UpdateStoreInput = z.infer<typeof updateStoreInputSchema>;

export type StoreDto = Store;

// --- facilities with docks (reuses the @buskplu/schema aggregate) -------------------

/**
 * The exhaustive dock record of the facility contract: every standard dock
 * code with its corridor position (all seven required, no others accepted).
 */
export const facilityDocksSchema = facilitySchema.shape.docks;

export const createFacilityInputSchema = z
  .object({
    id: UUID_SCHEMA.optional(),
    clientId: UUID_SCHEMA,
    name: z.string().min(1).max(200),
    entry: z.number().int().min(0),
    docks: facilityDocksSchema,
  })
  .strict();
export type CreateFacilityInput = z.infer<typeof createFacilityInputSchema>;

export const updateFacilityInputSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    entry: z.number().int().min(0).optional(),
    /** When present, replaces the whole dock set (must stay exhaustive). */
    docks: facilityDocksSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'empty patch' });
export type UpdateFacilityInput = z.infer<typeof updateFacilityInputSchema>;

export type FacilityDto = Facility;

// --- refuels ----------------------------------------------------------------------

export const createRefuelInputSchema = z
  .object({
    /** Client-generated UUIDv7 (the `refuels` PK has no default, TDD §7). */
    id: clientUuidSchema,
    truckId: UUID_SCHEMA,
    /** Only admins may create a refuel on behalf of another driver. */
    driverId: UUID_SCHEMA.optional(),
    refuelDate: isoDateSchema,
    km: z.number().int().min(0),
    liters: z.number().min(0.01).max(99999.99),
  })
  .strict();
export type CreateRefuelInput = z.infer<typeof createRefuelInputSchema>;

export interface RefuelDto {
  readonly id: string;
  readonly driverId: string;
  readonly truckId: string;
  readonly refuelDate: string;
  readonly km: number;
  readonly liters: number;
}

// --- helpers ----------------------------------------------------------------------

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

// --- admin list endpoints (T-210) -------------------------------------------------

/** Paged result shared by every admin GET list endpoint. */
export interface Paged<T> {
  readonly items: readonly T[];
  readonly total: number;
}

/**
 * Query contract of the admin list endpoints (T-210): optional text filter,
 * page size (1–200) and offset. Query params arrive as strings, so numeric
 * fields use `z.coerce`.
 */
export const listQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

/** Validates a request query, answering 400 `VALIDATION_ERROR` with every issue. */
export function parseListQuery(raw: unknown): ListQuery {
  const parsed = listQuerySchema.safeParse(raw ?? {});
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

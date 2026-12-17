/**
 * T-106 · API contracts for the web client (TDD §8): request payloads and
 * response shapes of `/api/v1`, mirrored as TypeScript types from the
 * `@buskplu/schema` aggregates and the api modules (T-102 auth, T-103
 * catalog, T-105 trips/plans/sync). Types only — no runtime schema lands in
 * the initial JS budget — plus the structural validation of the `/sync`
 * response the offline engine branches on.
 */
import type { LoadType, Shift, Trip, TripKind, TripStop, Weekday } from '@buskplu/schema';

export type Role = 'admin' | 'employee' | 'driver';

export interface SessionUser {
  readonly id: string;
  readonly role: Role;
  readonly name: string;
}

export interface CurrentUser extends SessionUser {
  readonly email: string;
}

export interface LoginResponse {
  readonly user: SessionUser;
}

/** Stop of the trip DTO served by the api: contract plus `note`/`docks` extensions. */
export interface TripStopDto extends TripStop {
  readonly note: string | null;
  readonly docks: Readonly<Record<string, number>>;
}

/** Trip DTO: the schema contract with the per-stop api extensions. */
export type TripDto = Omit<Trip, 'stops'> & { readonly stops: readonly TripStopDto[] };

export interface CreateTripStopInput {
  readonly id: string;
  readonly storeId: string;
  readonly types?: readonly LoadType[];
  readonly carts?: number;
  readonly done?: boolean;
  readonly note?: string | null;
  readonly docks?: Readonly<Record<string, number>>;
}

export interface CreateTripInput {
  /** Client-generated UUIDv7 (TDD §5.3, §7): the idempotent create key. */
  readonly id: string;
  readonly clientId?: string;
  readonly truckId: string;
  readonly tripDate: string;
  readonly shift?: Shift | null;
  readonly kind?: TripKind;
  readonly loadLabel?: string | null;
  readonly kmStart: number;
  readonly stops?: readonly CreateTripStopInput[];
}

/** Outbox create payload: the trip id travels as `tripId` on the mutation. */
export type CreateTripSyncPayload = Omit<CreateTripInput, 'id'>;

export interface UpdateTripInput {
  /** ADR-007: required, checked against the stored version; mismatch → conflict. */
  readonly version: number;
  readonly truckId?: string;
  readonly tripDate?: string;
  readonly shift?: Shift | null;
  readonly kind?: TripKind;
  readonly loadLabel?: string | null;
  readonly kmStart?: number;
  readonly stops?: readonly CreateTripStopInput[];
}

export interface CloseTripInput {
  readonly kmEnd: number;
}

export interface ListTripsQuery {
  readonly from?: string;
  readonly to?: string;
  readonly driver?: string;
}

/** Catalog read result: `data` is null on a 304 Not Modified match. */
export interface CatalogResponse<T> {
  readonly data: T | null;
  readonly etag: string | null;
}

export interface PlanStopInput {
  readonly storeId: string;
  readonly types?: readonly LoadType[];
}

export interface PlanTripInput {
  readonly weekday: Weekday;
  readonly shift: Shift;
  readonly kind?: TripKind;
  readonly loadLabel?: string | null;
  readonly stops?: readonly PlanStopInput[];
}

export interface CreatePlanTemplateInput {
  readonly clientId: string;
  readonly truckId?: string | null;
  readonly name: string;
  readonly routeNo?: number | null;
  readonly trips?: readonly PlanTripInput[];
}

/** PATCH: absent fields stay unchanged; `trips`, when present, replaces all. */
export interface PatchPlanTemplateInput {
  readonly truckId?: string | null;
  readonly name?: string;
  readonly routeNo?: number | null;
  readonly trips?: readonly PlanTripInput[];
}

/** Sync mutation types of T-105 (`apps/api/src/sync/contracts.ts`). */
export type SyncMutationType = 'trip.create' | 'trip.update' | 'trip.close';

export type SyncOpStatus = 'applied' | 'duplicate' | 'conflict' | 'rejected';

export interface SyncOpResult {
  /** UUIDv7 idempotency key of the mutation (TDD §5.3). */
  readonly id: string;
  readonly tripId: string;
  readonly type: SyncMutationType;
  readonly status: SyncOpStatus;
  readonly code?: string;
  readonly detail?: string;
  /** Trip version after an applied/duplicate mutation. */
  readonly version?: number;
  /** Current trip version for a conflict (ADR-007). */
  readonly currentVersion?: number;
}

export interface SyncMutation {
  readonly id: string;
  readonly tripId: string;
  readonly type: SyncMutationType;
  readonly payload: CreateTripSyncPayload | UpdateTripInput | CloseTripInput;
}

export interface SyncRequest {
  readonly mutations: readonly SyncMutation[];
}

export interface SyncResponse {
  readonly results: readonly SyncOpResult[];
}

const SYNC_MUTATION_TYPES: readonly SyncMutationType[] = [
  'trip.create',
  'trip.update',
  'trip.close',
];
const SYNC_OP_STATUSES: readonly SyncOpStatus[] = ['applied', 'duplicate', 'conflict', 'rejected'];

const isInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value);

const optionalString = (doc: Record<string, unknown>, key: string): string | undefined => {
  const value = doc[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const optionalInteger = (doc: Record<string, unknown>, key: string): number | undefined => {
  const value = doc[key];
  return isInteger(value) ? value : undefined;
};

function parseSyncOpResult(raw: unknown): SyncOpResult | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const doc = raw as Record<string, unknown>;
  const { id, tripId } = doc;
  if (typeof id !== 'string' || typeof tripId !== 'string') return null;
  const type = SYNC_MUTATION_TYPES.find((candidate) => candidate === doc['type']);
  const status = SYNC_OP_STATUSES.find((candidate) => candidate === doc['status']);
  if (type === undefined || status === undefined) return null;
  const version = optionalInteger(doc, 'version');
  const currentVersion = optionalInteger(doc, 'currentVersion');
  return {
    id,
    tripId,
    type,
    status,
    ...(optionalString(doc, 'code') !== undefined ? { code: optionalString(doc, 'code') } : {}),
    ...(optionalString(doc, 'detail') !== undefined
      ? { detail: optionalString(doc, 'detail') }
      : {}),
    ...(version !== undefined ? { version } : {}),
    ...(currentVersion !== undefined ? { currentVersion } : {}),
  };
}

/** Structural validation boundary for the `/sync` response; null → invalid. */
export function parseSyncResponse(raw: unknown): SyncResponse | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const doc = raw as Record<string, unknown>;
  const results = doc['results'];
  if (!Array.isArray(results)) return null;
  const parsed: SyncOpResult[] = [];
  for (const item of results) {
    const result = parseSyncOpResult(item);
    if (result === null) return null;
    parsed.push(result);
  }
  return { results: parsed };
}

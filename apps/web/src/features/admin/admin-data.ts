/**
 * T-210 · admin data layer: typed fetch wrapper for the admin GET list
 * endpoints (`/api/v1/admin/*`, admin role). GETs only — mutating admin
 * requests are not part of this task; when they land they must carry the
 * `X-CSRF-Token` header required by `apps/api/src/auth/csrf.ts`.
 *
 * DTOs mirror `apps/api/src/admin/contracts.ts`; errors are RFC 9457
 * `application/problem+json` documents mapped onto `ApiError` (reused from
 * the T-106 client module read-only). The fetch implementation is injectable
 * for tests.
 */

import { ApiError, ApiNetworkError, parseProblemDocument } from '../../api/errors.js';

export type AdminFetchLike = (url: string, init?: RequestInit) => Promise<Response>;

// --- DTOs (mirror of apps/api/src/admin/contracts.ts) -----------------------------

export type AdminClientRow = {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
};

export type AdminTruckRow = {
  readonly id: string;
  readonly plate: string;
  readonly alias: string | null;
  readonly active: boolean;
};

export type AdminUserRow = {
  readonly id: string;
  readonly role: 'admin' | 'employee' | 'driver';
  readonly name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly dni: string | null;
  readonly defaultTruckId: string | null;
  readonly defaultClientId: string | null;
  readonly clientIds: readonly string[];
  readonly active: boolean;
};

export type AdminStoreRow = {
  readonly id: string;
  readonly clientId: string;
  readonly shopCode: string;
  readonly name: string;
  readonly address: string | null;
  readonly city: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly phone: string | null;
  readonly opening: string | null;
  readonly hasWifi: boolean;
  readonly active: boolean;
};

export type AdminFacilityRow = {
  readonly id: string;
  readonly clientId: string;
  readonly name: string;
  readonly entry: number;
  readonly docks: Readonly<Record<string, number>>;
};

export type AdminRefuelRow = {
  readonly id: string;
  readonly driverId: string;
  readonly truckId: string;
  readonly refuelDate: string;
  readonly km: number;
  readonly liters: number;
};

// Type aliases (not interfaces) so each row is assignable to the table's
// index-signature row type without casts.

export type AdminRow =
  | AdminClientRow
  | AdminTruckRow
  | AdminUserRow
  | AdminStoreRow
  | AdminFacilityRow
  | AdminRefuelRow;

export interface AdminPage<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export type AdminEntity = 'clients' | 'trucks' | 'users' | 'stores' | 'facilities' | 'refuels';

export const ADMIN_ENTITIES: readonly AdminEntity[] = [
  'clients',
  'trucks',
  'users',
  'stores',
  'facilities',
  'refuels',
];

export interface AdminListQuery {
  readonly q?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface AdminApiClient {
  list(entity: AdminEntity, query?: AdminListQuery): Promise<AdminPage<AdminRow>>;
}

const toError = (raw: unknown, status: number): ApiError => {
  const problem = parseProblemDocument(raw, status);
  if (problem !== null) {
    return new ApiError({
      code: problem.code,
      status: problem.status,
      message: problem.detail ?? problem.title,
      problem,
    });
  }
  return new ApiError({
    code: 'UNKNOWN',
    status,
    message: `unexpected error response (HTTP ${status})`,
  });
};

const buildPath = (entity: AdminEntity, query: AdminListQuery): string => {
  const search = new URLSearchParams();
  if (query.q !== undefined && query.q !== '') search.set('q', query.q);
  if (query.limit !== undefined) search.set('limit', String(query.limit));
  if (query.offset !== undefined) search.set('offset', String(query.offset));
  const encoded = search.toString();
  const base = `/api/v1/admin/${entity}`;
  return encoded.length === 0 ? base : `${base}?${encoded}`;
};

const isPagedBody = (raw: unknown): raw is { readonly items: unknown; readonly total: unknown } =>
  typeof raw === 'object' && raw !== null && 'items' in raw && 'total' in raw;

export function createAdminApiClient(
  fetchImpl: AdminFetchLike = (...args) => globalThis.fetch(...args),
): AdminApiClient {
  return {
    list: async (entity, query = {}) => {
      let response: Response;
      try {
        response = await fetchImpl(buildPath(entity, query), {
          method: 'GET',
          credentials: 'include',
        });
      } catch (cause: unknown) {
        throw new ApiNetworkError(cause);
      }
      if (!response.ok) {
        let raw: unknown;
        try {
          raw = await response.json();
        } catch {
          raw = undefined;
        }
        throw toError(raw, response.status);
      }
      const body: unknown = await response.json();
      if (!isPagedBody(body) || !Array.isArray(body.items) || typeof body.total !== 'number') {
        throw new ApiError({
          code: 'INVALID_RESPONSE',
          status: response.status,
          message: 'admin list response does not match the paged contract',
        });
      }
      return { items: body.items as readonly AdminRow[], total: body.total };
    },
  };
}

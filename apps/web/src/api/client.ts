/**
 * T-106 · typed API client (TDD §8): a small fetch wrapper for `/api/v1`.
 *
 * - Session travels by cookie: every request uses `credentials: 'include'`.
 * - Mutating requests carry the custom CSRF header the api guard requires
 *   (`apps/api/src/auth/csrf.ts` reads `x-csrf-token`; a browser sends the
 *   `Origin` header itself, so the client never sets it).
 * - Errors are RFC 9457 `application/problem+json` documents mapped onto
 *   `ApiError` with the stable `code`; transport failures become
 *   `ApiNetworkError`.
 * - Catalog reads honor the ETag of T-103: pass `ifNoneMatch` and a 304
 *   answers as `{ data: null, etag }`.
 *
 * The fetch implementation is injectable for tests. Success bodies are
 * parsed as JSON and typed against these contracts; the single boundary
 * cast per call site is the validation limit — deep response validation
 * beyond the `/sync` results (which the offline engine branches on) stays
 * with the zod schemas of the api.
 */
import type { Facility, PlanTemplate, Store } from '@buskplu/schema';
import {
  parseSyncResponse,
  type CatalogResponse,
  type CloseTripInput,
  type CreatePlanTemplateInput,
  type CreateTripInput,
  type CurrentUser,
  type ListTripsQuery,
  type LoginResponse,
  type PatchPlanTemplateInput,
  type SyncRequest,
  type SyncResponse,
  type TripDto,
  type UpdateTripInput,
} from './contracts.js';
import { ApiError, ApiNetworkError, parseProblemDocument, type ProblemDocument } from './errors.js';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  /** Base URL prepended to every path; empty for same-origin (Caddy `/api/*`). */
  readonly baseUrl?: string;
  /** Fetch implementation; defaults to `globalThis.fetch`. */
  readonly fetch?: FetchLike;
  /** Opaque token sent as `X-CSRF-Token` on mutating methods. */
  readonly csrfToken?: string;
}

export interface ApiClient {
  login(email: string, password: string): Promise<LoginResponse>;
  logout(): Promise<void>;
  me(): Promise<CurrentUser>;

  listStores(options?: {
    readonly ifNoneMatch?: string;
  }): Promise<CatalogResponse<readonly Store[]>>;
  getFacility(
    id: string,
    options?: { readonly ifNoneMatch?: string },
  ): Promise<CatalogResponse<Facility>>;

  listPlanTemplates(): Promise<readonly PlanTemplate[]>;
  createPlanTemplate(input: CreatePlanTemplateInput): Promise<PlanTemplate>;
  patchPlanTemplate(id: string, input: PatchPlanTemplateInput): Promise<PlanTemplate>;

  createTrip(input: CreateTripInput): Promise<TripDto>;
  updateTrip(id: string, input: UpdateTripInput): Promise<TripDto>;
  closeTrip(id: string, input: CloseTripInput): Promise<TripDto>;
  listTrips(query?: ListTripsQuery): Promise<readonly TripDto[]>;

  sync(request: SyncRequest): Promise<SyncResponse>;
}

const CSRF_HEADER = 'X-CSRF-Token';
const MUTATING_METHODS: readonly string[] = ['POST', 'PUT', 'PATCH', 'DELETE'];

const defaultFetch = (): FetchLike => {
  const bound = globalThis.fetch;
  if (typeof bound !== 'function') {
    throw new Error('createApiClient: fetch is unavailable in this environment; inject one');
  }
  return (url, init) => bound(url, init);
};

const CSRF_COOKIE_PREFIX = '__Host-buskplu_csrf=';

const readCsrfCookie = (): string | null => {
  if (typeof document === 'undefined') return null;
  const entry = document.cookie
    .split('; ')
    .find((candidate) => candidate.startsWith(CSRF_COOKIE_PREFIX));
  if (entry === undefined) return null;
  try {
    return decodeURIComponent(entry.slice(CSRF_COOKIE_PREFIX.length));
  } catch {
    return null;
  }
};

const defaultCsrfToken = (): string => {
  const fromCookie = readCsrfCookie();
  if (fromCookie !== null && fromCookie.length > 0) return fromCookie;
  const cryptoRef = globalThis.crypto;
  return typeof cryptoRef?.randomUUID === 'function' ? cryptoRef.randomUUID() : 'buskplu-csrf';
};

interface RequestOutput<T> {
  readonly status: number;
  readonly data: T | null;
  readonly etag: string | null;
}

const readBody = async (response: Response): Promise<unknown | undefined> => {
  const text = await response.text();
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = options.baseUrl ?? '';
  const fetchImpl = options.fetch ?? defaultFetch();
  const csrfToken = options.csrfToken ?? defaultCsrfToken();

  const toError = (raw: unknown, status: number): ApiError => {
    const problem: ProblemDocument | null = parseProblemDocument(raw, status);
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

  /** One request; throws `ApiError`/`ApiNetworkError` on failure. */
  const request = async <T>(
    method: string,
    path: string,
    init: { readonly body?: unknown; readonly ifNoneMatch?: string } = {},
  ): Promise<RequestOutput<T>> => {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    if (MUTATING_METHODS.includes(method)) headers[CSRF_HEADER] = csrfToken;
    if (init.ifNoneMatch !== undefined) headers['if-none-match'] = init.ifNoneMatch;

    let response: Response;
    try {
      response = await fetchImpl(baseUrl + path, {
        method,
        headers,
        credentials: 'include',
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    } catch (cause: unknown) {
      throw new ApiNetworkError(cause);
    }

    const etag = response.headers.get('etag');
    // 304 arrives before the error mapping: it is a successful revalidation.
    if (response.status === 304) {
      return { status: response.status, data: null, etag };
    }
    if (!response.ok) {
      throw toError(await readBody(response), response.status);
    }
    if (response.status === 204) {
      return { status: response.status, data: null, etag };
    }
    const raw = await readBody(response);
    if (raw === undefined) {
      throw new ApiError({
        code: 'INVALID_RESPONSE',
        status: response.status,
        message: 'response body is not valid JSON',
      });
    }
    return { status: response.status, data: raw as T, etag };
  };

  /** Unwraps a typed body; null is never valid for these endpoints. */
  const data = async <T>(
    method: string,
    path: string,
    init: { readonly body?: unknown } = {},
  ): Promise<T> => {
    const output = await request<T>(method, path, init);
    if (output.data === null) {
      throw new ApiError({
        code: 'INVALID_RESPONSE',
        status: output.status,
        message: 'unexpected empty response body',
      });
    }
    return output.data;
  };

  const catalog = <T>(output: RequestOutput<T>): CatalogResponse<T> => ({
    data: output.data,
    etag: output.etag,
  });

  const listTripsPath = (query?: ListTripsQuery): string => {
    const search = new URLSearchParams();
    if (query?.from !== undefined) search.set('from', query.from);
    if (query?.to !== undefined) search.set('to', query.to);
    if (query?.driver !== undefined) search.set('driver', query.driver);
    const encoded = search.toString();
    return encoded.length === 0 ? '/api/v1/trips' : `/api/v1/trips?${encoded}`;
  };

  return {
    login: (email, password) =>
      data<LoginResponse>('POST', '/api/v1/auth/login', { body: { email, password } }),
    logout: async () => {
      await request<void>('POST', '/api/v1/auth/logout');
    },
    me: () => data<CurrentUser>('GET', '/api/v1/me'),

    listStores: async (options) =>
      catalog(
        await request<readonly Store[]>('GET', '/api/v1/stores', {
          ifNoneMatch: options?.ifNoneMatch,
        }),
      ),
    getFacility: async (id, options) =>
      catalog(
        await request<Facility>('GET', `/api/v1/facilities/${encodeURIComponent(id)}`, {
          ifNoneMatch: options?.ifNoneMatch,
        }),
      ),

    listPlanTemplates: () => data<readonly PlanTemplate[]>('GET', '/api/v1/plan-templates'),
    createPlanTemplate: (input) =>
      data<PlanTemplate>('POST', '/api/v1/plan-templates', { body: input }),
    patchPlanTemplate: (id, input) =>
      data<PlanTemplate>('PATCH', `/api/v1/plan-templates/${encodeURIComponent(id)}`, {
        body: input,
      }),

    createTrip: (input) => data<TripDto>('POST', '/api/v1/trips', { body: input }),
    updateTrip: (id, input) =>
      data<TripDto>('PATCH', `/api/v1/trips/${encodeURIComponent(id)}`, { body: input }),
    closeTrip: (id, input) =>
      data<TripDto>('POST', `/api/v1/trips/${encodeURIComponent(id)}/close`, { body: input }),
    listTrips: (query) => data<readonly TripDto[]>('GET', listTripsPath(query)),

    sync: async (request) => {
      const raw = await data<unknown>('POST', '/api/v1/sync', { body: request });
      const parsed = parseSyncResponse(raw);
      if (parsed === null) {
        throw new ApiError({
          code: 'INVALID_RESPONSE',
          status: 200,
          message: 'sync response does not match the per-op result contract',
        });
      }
      return parsed;
    },
  };
}

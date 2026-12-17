/**
 * T-220 · typed refuel API wrapper (RFC FR-D8, TDD §8): `POST /api/v1/refuels`
 * (driver own) following the exact conventions of the T-106 client
 * (`apps/web/src/api/client.ts`): cookie session (`credentials: 'include'`),
 * CSRF header on mutating methods, and RFC 9457 `problem+json` errors mapped
 * onto the shared `ApiError`/`ApiNetworkError` types.
 *
 * Why a wrapper instead of a method on `createApiClient`: the T-106 client
 * has no refuels endpoint yet and that module is outside this task's edit
 * surfaces, so this feature reuses its error mapping and request shape
 * without touching it.
 */
import type { FetchLike } from '../../api/client.js';
import {
  ApiError,
  ApiNetworkError,
  parseProblemDocument,
  type ProblemDocument,
} from '../../api/errors.js';
import type { RefuelCreated, RefuelInput } from './refuel-model.js';

export interface RefuelApi {
  createRefuel(input: RefuelInput): Promise<RefuelCreated>;
}

export interface RefuelApiOptions {
  /** Base URL prepended to the path; empty for same-origin (Caddy `/api/*`). */
  readonly baseUrl?: string;
  /** Fetch implementation; defaults to `globalThis.fetch`. */
  readonly fetch?: FetchLike;
  /** Opaque token sent as `X-CSRF-Token` (same contract as the T-106 client). */
  readonly csrfToken?: string;
}

const CSRF_HEADER = 'X-CSRF-Token';

const defaultFetch = (): FetchLike => {
  const bound = globalThis.fetch;
  if (typeof bound !== 'function') {
    throw new Error('createRefuelApi: fetch is unavailable in this environment; inject one');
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

export function createRefuelApi(options: RefuelApiOptions = {}): RefuelApi {
  const baseUrl = options.baseUrl ?? '';
  const fetchImpl = options.fetch ?? defaultFetch();
  const csrfToken = options.csrfToken ?? defaultCsrfToken();

  return {
    createRefuel: async (input) => {
      let response: Response;
      try {
        response = await fetchImpl(baseUrl + '/api/v1/refuels', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [CSRF_HEADER]: csrfToken,
          },
          credentials: 'include',
          body: JSON.stringify(input),
        });
      } catch (cause: unknown) {
        throw new ApiNetworkError(cause);
      }

      if (!response.ok) {
        let raw: unknown;
        try {
          raw = JSON.parse(await response.text()) as unknown;
        } catch {
          raw = undefined;
        }
        const problem: ProblemDocument | null = parseProblemDocument(raw, response.status);
        if (problem !== null) {
          throw new ApiError({
            code: problem.code,
            status: problem.status,
            message: problem.detail ?? problem.title,
            problem,
          });
        }
        throw new ApiError({
          code: 'UNKNOWN',
          status: response.status,
          message: `unexpected error response (HTTP ${response.status})`,
        });
      }

      // Single boundary parse, like the T-106 client call sites.
      const text = await response.text();
      if (text.length === 0) {
        throw new ApiError({
          code: 'INVALID_RESPONSE',
          status: response.status,
          message: 'unexpected empty response body',
        });
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new ApiError({
          code: 'INVALID_RESPONSE',
          status: response.status,
          message: 'response body is not valid JSON',
        });
      }
      return parsed as RefuelCreated;
    },
  };
}

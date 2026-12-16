/**
 * T-102 · CSRF guard (TDD §9: "CSRF con cabecera personalizada más
 * comprobación de origen").
 *
 * Applied as an `onRequest` hook to mutating methods:
 * 1. the request must carry a non-empty custom header (`X-CSRF-Token`),
 *    which a cross-site form or simple request cannot set;
 * 2. an `Origin` header, when present, must be same-origin (derived from the
 *    request `Host`) or explicitly allowed — cross-site XHR is rejected.
 */
import { AppError } from '../core/errors';
import type { onRequestHookHandler } from 'fastify';

const MUTATING_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const CSRF_TOKEN_HEADER = 'x-csrf-token';

export interface CsrfGuardOptions {
  /** Origins (besides same-origin) accepted for mutating requests. */
  readonly allowedOrigins?: readonly string[];
}

function csrfError(detail: string): AppError {
  return new AppError({ code: 'CSRF_FAILED', status: 403, title: 'Forbidden', detail });
}

export function csrfGuard(options: CsrfGuardOptions = {}): onRequestHookHandler {
  const allowedOrigins = options.allowedOrigins ?? [];

  return async (request) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }

    const token = request.headers[CSRF_TOKEN_HEADER];
    if (typeof token !== 'string' || token.trim().length === 0) {
      throw csrfError('Missing CSRF token header');
    }

    const origin = request.headers.origin;
    if (typeof origin !== 'string' || origin.length === 0) {
      return;
    }
    const host = request.headers.host;
    const sameOrigin =
      typeof host === 'string' && (origin === `https://${host}` || origin === `http://${host}`);
    if (!sameOrigin && !allowedOrigins.includes(origin)) {
      throw csrfError('Cross-origin request rejected');
    }
  };
}

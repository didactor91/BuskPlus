/**
 * T-102 · CSRF guard (TDD §9: "CSRF con cabecera personalizada más
 * comprobación de origen").
 *
 * Applied as an `onRequest` hook to mutating methods:
 * 1. the request must carry a non-empty custom header (`X-CSRF-Token`),
 *    which a cross-site form or simple request cannot set;
 * 2. when the `__Host-buskplu_csrf` cookie is present (set at login), the
 *    header must match it exactly (double-submit);
 * 3. an `Origin` header, when present, must be same-origin (derived from the
 *    request `Host`) or explicitly allowed — cross-site XHR is rejected.
 */
import { timingSafeEqual } from 'node:crypto';

import { AppError } from '../core/errors';
import type { onRequestHookHandler } from 'fastify';

import { CSRF_COOKIE_NAME, parseCookieValue } from './cookies';

const MUTATING_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const CSRF_TOKEN_HEADER = 'x-csrf-token';

export interface CsrfGuardOptions {
  /** Origins (besides same-origin) accepted for mutating requests. */
  readonly allowedOrigins?: readonly string[];
}

function csrfError(detail: string): AppError {
  return new AppError({ code: 'CSRF_FAILED', status: 403, title: 'Forbidden', detail });
}

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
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

    // Double-submit: when the browser holds the CSRF cookie, the header must
    // carry the exact same value (constant-time compare).
    const cookieToken = parseCookieValue(request.headers.cookie, CSRF_COOKIE_NAME);
    if (cookieToken !== null && !sameToken(token, cookieToken)) {
      throw csrfError('CSRF token does not match the CSRF cookie');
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

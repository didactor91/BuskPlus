/**
 * T-102 · auth guards (TDD §8): `requireAuth` / `requireRole(...)` hooks and
 * the resource-ownership check that denies IDOR. Reusable by later tasks.
 */
import type { preHandlerHookHandler } from 'fastify';
import type { Sql } from 'postgres';

import { AppError } from '../core/errors';

import { parseSessionCookie } from './cookies';
import { findSession } from './sessions';
import type { AuthUser, Role } from './user';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `authGuard`; absent when the request is not authenticated. */
    user?: AuthUser;
  }
}

export function unauthenticatedError(): AppError {
  return new AppError({
    code: 'UNAUTHENTICATED',
    status: 401,
    title: 'Unauthorized',
    detail: 'Authentication required',
  });
}

function forbiddenError(detail: string): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, title: 'Forbidden', detail });
}

/** Returns the user set by `authGuard`, or throws a 401 problem. */
export function requireUser(request: { user?: AuthUser }): AuthUser {
  const user = request.user;
  if (user === undefined) {
    throw unauthenticatedError();
  }
  return user;
}

/**
 * `requireAuth`: resolves the session cookie, loads the session user and
 * attaches it to the request; otherwise 401 `UNAUTHENTICATED`.
 */
export function authGuard(sql: Sql): preHandlerHookHandler {
  return async (request) => {
    const token = parseSessionCookie(request.headers.cookie);
    if (token === null) {
      throw unauthenticatedError();
    }
    const user = await findSession(sql, token);
    if (user === null) {
      throw unauthenticatedError();
    }
    request.user = user;
  };
}

/**
 * `requireRole(...)`: after `authGuard`, requires one of the given roles;
 * otherwise 403 `FORBIDDEN`.
 */
export function roleGuard(...roles: readonly Role[]): preHandlerHookHandler {
  return async (request) => {
    const user = requireUser(request);
    if (!roles.includes(user.role)) {
      throw forbiddenError('Insufficient role');
    }
  };
}

/**
 * Resource ownership (TDD §8: "un conductor solo ve y edita lo suyo"):
 * admins pass, the owner passes, everybody else gets 403 `FORBIDDEN` —
 * IDOR denied.
 */
export function assertOwnership(user: AuthUser, resourceOwnerId: string, entity: string): void {
  if (user.role === 'admin' || user.id === resourceOwnerId) {
    return;
  }
  throw forbiddenError(`You do not own this ${entity}`);
}

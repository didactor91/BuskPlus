/**
 * T-102 · session cookie helpers (TDD §9: cookie `HttpOnly; Secure; SameSite=Lax`).
 *
 * The cookie carries the raw session token; the database stores only its
 * SHA-256 hash. No `@fastify/cookie` dependency: the header is built and
 * parsed manually.
 */
export const SESSION_COOKIE_NAME = 'buskplu_session';
/** Double-submit CSRF cookie: readable by the same-origin web client. */
export const CSRF_COOKIE_NAME = '__Host-buskplu_csrf';

export function serializeSessionCookie(token: string, maxAgeSeconds: number): string {
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds));
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
}

export function serializeCsrfCookie(token: string): string {
  return `${CSRF_COOKIE_NAME}=${token}; Path=/; Secure; SameSite=Lax`;
}

export function clearCsrfCookie(): string {
  return `${CSRF_COOKIE_NAME}=; Path=/; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
}

/** Extracts one cookie value out of a `Cookie` header, or `null` when absent. */
export function parseCookieValue(header: string | undefined | null, name: string): string | null {
  if (header === undefined || header === null) {
    return null;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    if (part.slice(0, separator).trim() === name) {
      const value = part.slice(separator + 1).trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

/** Extracts the session token from a `Cookie` header, or `null` when absent. */
export function parseSessionCookie(header: string | undefined | null): string | null {
  return parseCookieValue(header, SESSION_COOKIE_NAME);
}

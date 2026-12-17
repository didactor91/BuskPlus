/**
 * T-102 · session cookie helpers (TDD §9: cookie `HttpOnly; Secure; SameSite=Lax`).
 */
import { describe, expect, it } from 'vitest';

import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  clearCsrfCookie,
  clearSessionCookie,
  parseCookieValue,
  parseSessionCookie,
  serializeCsrfCookie,
  serializeSessionCookie,
} from './cookies';

describe('session cookie (TDD §9)', () => {
  it('serializes the session cookie with the required flags', () => {
    const cookie = serializeSessionCookie('tok', 3600);

    expect(cookie.startsWith(`${SESSION_COOKIE_NAME}=tok;`)).toBe(true);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=3600');
  });

  it('clears the cookie with the same flags', () => {
    const cookie = clearSessionCookie();

    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('parses the session token out of a cookie header', () => {
    expect(parseSessionCookie(`${SESSION_COOKIE_NAME}=abc; theme=dark`)).toBe('abc');
    expect(parseSessionCookie('theme=dark')).toBeNull();
    expect(parseSessionCookie(undefined)).toBeNull();
    expect(parseSessionCookie(`${SESSION_COOKIE_NAME}=`)).toBeNull();
  });
});

describe('CSRF cookie (double-submit)', () => {
  it('serializes a same-origin readable cookie with Secure and SameSite=Lax', () => {
    const cookie = serializeCsrfCookie('csrf-token');

    expect(cookie.startsWith(`${CSRF_COOKIE_NAME}=csrf-token;`)).toBe(true);
    expect(cookie).toContain('__Host-');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('HttpOnly');
  });

  it('clears the CSRF cookie with Max-Age=0', () => {
    const cookie = clearCsrfCookie();

    expect(cookie).toContain(`${CSRF_COOKIE_NAME}=;`);
    expect(cookie).toContain('Max-Age=0');
  });

  it('parses one named cookie out of a multi-cookie header', () => {
    const header = `buskplu_session=abc; ${CSRF_COOKIE_NAME}=xyz; theme=dark`;
    expect(parseCookieValue(header, CSRF_COOKIE_NAME)).toBe('xyz');
    expect(parseCookieValue(header, 'missing')).toBeNull();
    expect(parseCookieValue(header, 'buskplu_session')).toBe('abc');
  });
});

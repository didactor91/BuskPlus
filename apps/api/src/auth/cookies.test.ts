/**
 * T-102 · session cookie helpers (TDD §9: cookie `HttpOnly; Secure; SameSite=Lax`).
 */
import { describe, expect, it } from 'vitest';

import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  parseSessionCookie,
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

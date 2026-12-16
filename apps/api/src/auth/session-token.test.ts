/**
 * T-102 · session token (TDD §9: random 32-byte token, only its hash stored).
 */
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { generateSessionToken, hashSessionToken } from './sessions';

describe('session tokens (TDD §9)', () => {
  it('is the base64url encoding of exactly 32 random bytes', () => {
    const token = generateSessionToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(Buffer.from(token, 'base64url').byteLength).toBe(32);
    expect(generateSessionToken()).not.toBe(generateSessionToken());
  });

  it('hashes with SHA-256, deterministically and 32 bytes long', () => {
    const hash = hashSessionToken('abc');
    const expected = createHash('sha256').update('abc', 'utf8').digest();

    expect(hash.equals(expected)).toBe(true);
    expect(hash.byteLength).toBe(32);
  });
});

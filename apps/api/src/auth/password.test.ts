/**
 * T-102 · password hashing (TDD §9: argon2id).
 */
import { describe, expect, it } from 'vitest';

import { ARGON2ID_OPTIONS, hashPassword, verifyPassword } from './password';

describe('password hashing (TDD §9: argon2id)', () => {
  it('produces an argon2id PHC string with the configured parameters', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('v=19');
    expect(hash).toContain(`m=${ARGON2ID_OPTIONS.memoryCost}`);
    expect(hash).toContain(`t=${ARGON2ID_OPTIONS.timeCost}`);
    expect(hash).toContain(`p=${ARGON2ID_OPTIONS.parallelism}`);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('s3cret!');

    expect(await verifyPassword(hash, 's3cret!')).toBe(true);
    expect(await verifyPassword(hash, 'wrong')).toBe(false);
  });

  it('uses a random salt, so identical passwords get different hashes', async () => {
    const first = await hashPassword('same');
    const second = await hashPassword('same');

    expect(first).not.toBe(second);
    expect(await verifyPassword(first, 'same')).toBe(true);
    expect(await verifyPassword(second, 'same')).toBe(true);
  });

  it('returns false instead of throwing on a malformed stored hash', async () => {
    expect(await verifyPassword('not-a-phc-string', 'whatever')).toBe(false);
  });
});

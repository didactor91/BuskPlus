/**
 * T-102 · password hashing (TDD §9: argon2id).
 *
 * OWASP-recommended parameters: 19 MiB of memory, 2 iterations, 1 lane.
 * Verification never throws on a malformed stored hash — it reports a plain
 * `false`, so a corrupted row reads as a failed login, not a 500.
 */
import { hash, verify, type Algorithm, type Options } from '@node-rs/argon2';

/** Ambient const enum from the NAPI bindings (`Algorithm.Argon2id`, value 2). */
const ARGON2ID: Algorithm = 2;

export const ARGON2ID_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} satisfies Options;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2ID_OPTIONS);
}

export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

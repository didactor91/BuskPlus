/**
 * T-104 · blind index (TDD §9).
 *
 * Exact-match lookup over encrypted columns (login by email):
 *   `blindIndex = HMAC-SHA256(valor normalizado, APP_BIDX_KEY)`
 *
 * Normalization: emails are trimmed (leading/trailing whitespace removed)
 * and lowercased before hashing, so case or spacing differences do not
 * fragment the index. The blind index supports equality only — no prefix or
 * range search — which is what TDD §9 requires.
 *
 * The key comes from `core/config.ts` (`APP_BIDX_KEY`, 32-byte base64) and is
 * never logged, stored or committed.
 */
import { createHmac } from 'node:crypto';

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function blindIndex(normalizedValue: string, key: Uint8Array): Buffer {
  return createHmac('sha256', key).update(Buffer.from(normalizedValue, 'utf8')).digest();
}

/**
 * T-106 · UUIDv7 generation (TDD §5.3, RFC 9562): every outbox mutation and
 * every client-side trip id carries a time-ordered UUIDv7 so the sync server
 * accepts the key as its idempotency ledger. No dependencies: 48-bit Unix
 * millisecond timestamp + 74 random bits with version 7 and variant 10xx.
 */

const UUID_V7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const isUuidV7 = (value: unknown): value is string =>
  typeof value === 'string' && UUID_V7_PATTERN.test(value);

export function createUuidV7(now: number = Date.now()): string {
  const cryptoRef = globalThis.crypto;
  if (typeof cryptoRef?.getRandomValues !== 'function') {
    throw new Error('createUuidV7: crypto.getRandomValues is unavailable');
  }
  const bytes = new Uint8Array(16);
  cryptoRef.getRandomValues(bytes);

  // 48-bit big-endian Unix timestamp in milliseconds (bytes 0–5).
  const timestampHigh = Math.floor(now / 0x1_0000_0000);
  const timestampLow = now % 0x1_0000_0000;
  const at = (index: number): number => bytes[index] ?? 0;
  bytes[0] = (timestampHigh >>> 8) & 0xff;
  bytes[1] = timestampHigh & 0xff;
  bytes[2] = (timestampLow >>> 24) & 0xff;
  bytes[3] = (timestampLow >>> 16) & 0xff;
  bytes[4] = (timestampLow >>> 8) & 0xff;
  bytes[5] = timestampLow & 0xff;
  bytes[6] = (at(6) & 0x0f) | 0x70; // version 7
  bytes[8] = (at(8) & 0x3f) | 0x80; // variant 10xx (first nibble of byte 8)

  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

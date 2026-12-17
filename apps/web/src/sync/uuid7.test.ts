/**
 * T-106 · UUIDv7 tests (TDD §5.3): every outbox mutation carries a UUIDv7
 * idempotency key, so the format contract is what the sync server accepts.
 */
import { describe, expect, it } from 'vitest';

import { createUuidV7, isUuidV7 } from './uuid7.js';

describe('createUuidV7', () => {
  it('generates a valid UUIDv7 string', () => {
    expect(isUuidV7(createUuidV7())).toBe(true);
  });

  it('encodes the 48-bit Unix timestamp in the first six bytes', () => {
    const at = Date.UTC(2026, 0, 2, 10, 30, 0);
    const value = createUuidV7(at);
    const hex = value.replaceAll('-', '').slice(0, 12);
    const decoded = Number.parseInt(hex, 16);
    expect(decoded).toBe(at);
    // version 7 at the first nibble of the third group
    expect(value[14]).toBe('7');
    // RFC 9562 variant 10xx at the first nibble of the fourth group
    expect(['8', '9', 'a', 'b']).toContain(value[19]);
  });

  it('produces different values for consecutive calls', () => {
    const first = createUuidV7();
    const second = createUuidV7();
    expect(first).not.toBe(second);
  });

  it('sorts by creation time (time-ordered keys)', () => {
    const earlier = createUuidV7(Date.UTC(2026, 0, 1));
    const later = createUuidV7(Date.UTC(2026, 0, 2));
    expect(earlier < later).toBe(true);
  });
});

describe('isUuidV7', () => {
  it('accepts a well-formed UUIDv7', () => {
    expect(isUuidV7('0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b')).toBe(true);
  });

  it('rejects other versions, variants and junk', () => {
    expect(isUuidV7('0195c8e2-7f6a-4c0e-9a1b-2c3d4e5f6a7b')).toBe(false); // v4
    expect(isUuidV7('0195c8e2-7f6a-7c0e-c9a1-2c3d4e5f6a7b')).toBe(false); // bad variant
    expect(isUuidV7('not-a-uuid')).toBe(false);
    expect(isUuidV7(42)).toBe(false);
    expect(isUuidV7(null)).toBe(false);
  });
});

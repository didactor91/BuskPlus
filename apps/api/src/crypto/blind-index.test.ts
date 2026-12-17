/**
 * T-104 · blind index (TDD §9): `HMAC-SHA256(valor normalizado, APP_BIDX_KEY)`
 * for exact-match lookup over encrypted values (login by email). The key is
 * validated by `core/config.ts` (32-byte base64) and never logged or stored.
 */
import { describe, expect, it } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { ConfigError, parseConfig } from '../core/config';
import { blindIndex, normalizeEmail } from './blind-index';

const KEY = randomBytes(32);

describe('blindIndex', () => {
  it('is HMAC-SHA256(key, normalized value as UTF-8)', () => {
    const value = 'user@example.com';

    const index = blindIndex(value, KEY);

    expect(
      Buffer.from(index).equals(createHmac('sha256', KEY).update(value, 'utf8').digest()),
    ).toBe(true);
  });

  it('returns 32 bytes and is deterministic', () => {
    expect(Buffer.from(blindIndex('a@b.es', KEY)).byteLength).toBe(32);
    expect(
      Buffer.from(blindIndex('a@b.es', KEY)).equals(Buffer.from(blindIndex('a@b.es', KEY))),
    ).toBe(true);
  });

  it('differs for different values and for different keys', () => {
    expect(
      Buffer.from(blindIndex('a@b.es', KEY)).equals(Buffer.from(blindIndex('b@b.es', KEY))),
    ).toBe(false);
    expect(
      Buffer.from(blindIndex('a@b.es', KEY)).equals(
        Buffer.from(blindIndex('a@b.es', randomBytes(32))),
      ),
    ).toBe(false);
  });
});

describe('normalizeEmail (documented normalization: trim + lowercase)', () => {
  it('trims surrounding whitespace and lowercases', () => {
    expect(normalizeEmail('  User@Example.COM \n')).toBe('user@example.com');
    expect(normalizeEmail('USER@EXAMPLE.COM')).toBe('user@example.com');
    expect(normalizeEmail('')).toBe('');
  });

  it('normalizes equal emails to the same blind index', () => {
    expect(
      Buffer.from(blindIndex(normalizeEmail('  User@Example.COM '), KEY)).equals(
        Buffer.from(blindIndex(normalizeEmail('user@example.com'), KEY)),
      ),
    ).toBe(true);
  });
});

describe('config integration (APP_BIDX_KEY)', () => {
  const BIDX_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='; // 32 bytes
  const VALID_ENV: Record<string, string | undefined> = {
    PORT: '3000',
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
  };

  it('parses APP_BIDX_KEY into a 32-byte key', () => {
    const config = parseConfig({ ...VALID_ENV, APP_BIDX_KEY: BIDX_KEY });

    expect(config.appBidxKey).toBeInstanceOf(Uint8Array);
    expect(config.appBidxKey?.byteLength).toBe(32);
  });

  it('rejects an invalid or wrong-length APP_BIDX_KEY', () => {
    expect(() => parseConfig({ ...VALID_ENV, APP_BIDX_KEY: 'not base64!!' })).toThrow(ConfigError);
    expect(() => parseConfig({ ...VALID_ENV, APP_BIDX_KEY: 'AAAA' })).toThrow(ConfigError);
    expect(() => parseConfig({ ...VALID_ENV, APP_BIDX_KEY: 'AAAA' })).toThrow(/32 bytes/);
  });

  it('leaves APP_BIDX_KEY optional and keeps the encrypted-key set intact', () => {
    const config = parseConfig({ ...VALID_ENV, APP_ENC_KEYS: `1:${BIDX_KEY}` });

    expect(config.appBidxKey).toBeUndefined();
    expect(config.appEncKeys).toHaveLength(1);
  });
});

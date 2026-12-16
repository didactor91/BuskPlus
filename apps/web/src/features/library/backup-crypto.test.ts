import { describe, expect, it } from 'vitest';
import {
  PBKDF2_ITERATIONS,
  decryptJson,
  encryptJson,
  isEncryptedBackup,
} from './backup-crypto.js';

describe('backup encryption (TDD §9 client export)', () => {
  it('uses PBKDF2-SHA256 with at least 600 000 iterations and AES-GCM', () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it('encrypts into a JSON envelope with salt and nonce (iv) in the header', async () => {
    const text = await encryptJson({ hello: 'mundo' }, 'clave-secreta');
    const envelope = JSON.parse(text) as {
      app?: unknown;
      kind?: unknown;
      enc?: { kdf?: unknown; iterations?: unknown; salt?: unknown; iv?: unknown; data?: unknown };
    };
    expect(envelope.app).toBe('buskplu');
    expect(envelope.kind).toBe('backup-encrypted');
    expect(envelope.enc?.kdf).toBe('PBKDF2-SHA256');
    expect(envelope.enc?.iterations).toBe(PBKDF2_ITERATIONS);
    // Salt (16 B) and iv (12 B) travel in the header, base64; never the plaintext.
    const salt = envelope.enc?.salt;
    const iv = envelope.enc?.iv;
    if (typeof salt !== 'string' || typeof iv !== 'string') throw new Error('missing salt or iv');
    expect(salt.length).toBeLessThanOrEqual(24);
    expect(iv.length).toBeLessThanOrEqual(24);
    expect(text).not.toContain('mundo');
  });

  it('round-trips the encrypted backup with the right passphrase', async () => {
    const value = { app: 'buskplu', state: { trips: [1, 2] } };
    const text = await encryptJson(value, 'mi-contraseña');
    expect(await decryptJson(text, 'mi-contraseña')).toEqual(value);
  });

  it('rejects a wrong passphrase', async () => {
    const text = await encryptJson({ a: 1 }, 'correcta');
    await expect(decryptJson(text, 'incorrecta')).rejects.toThrow();
  });

  it('rejects garbage or truncated envelopes', async () => {
    await expect(decryptJson('no json', 'correcta')).rejects.toThrow();
    await expect(decryptJson('{"app":"buskplu"}', 'correcta')).rejects.toThrow();
  });

  it('detects encrypted envelopes without decrypting', async () => {
    const text = await encryptJson({ a: 1 }, 'c');
    expect(isEncryptedBackup(JSON.parse(text))).toBe(true);
    expect(isEncryptedBackup({ app: 'buskplu', kind: 'backup' })).toBe(false);
    expect(isEncryptedBackup(null)).toBe(false);
  });

  it('uses a fresh salt and nonce on every export', async () => {
    const a = await encryptJson({ a: 1 }, 'c');
    const b = await encryptJson({ a: 1 }, 'c');
    expect(a).not.toBe(b);
  });
});

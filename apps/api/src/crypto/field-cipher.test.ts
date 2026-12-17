/**
 * T-104 · field cipher (TDD §9): AES-256-GCM with a random 12-byte nonce and
 * AAD `table.column.id`, stored as `[version 1 B][keyId 1 B][nonce 12 B][ct‖tag]`.
 * Writes use the newest key of the keyset; reads accept any configured key.
 * Tampered ciphertext and AAD mismatches must fail authentication.
 */
import { describe, expect, it } from 'vitest';
import { createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import type { EncKey } from '../core/config';
import {
  decryptField,
  encryptField,
  FieldCryptoError,
  rotateBatch,
  rotateField,
  type FieldRef,
  type RotatableRow,
} from './field-cipher';

/** Cached by id so every keyset built from the same id shares key material. */
const KEY_CACHE = new Map<string, EncKey>();

function keyOf(id: string): EncKey {
  let key = KEY_CACHE.get(id);
  if (key === undefined) {
    key = { id, key: randomBytes(32) };
    KEY_CACHE.set(id, key);
  }
  return key;
}

const FIELD: FieldRef = { table: 'users', column: 'email', id: randomUUID() };

/** Byte offsets of the TDD §9 stored layout. */
const VERSION_OFFSET = 0;
const KEY_ID_OFFSET = 1;
const NONCE_OFFSET = 2;
const TAG_LENGTH = 16;

function keyset(...ids: readonly string[]): readonly EncKey[] {
  return ids.map(keyOf);
}

describe('encryptField (stored layout)', () => {
  it('produces exactly [version 1][keyId 1][nonce 12][ciphertext‖tag]', () => {
    const keys = keyset('7');
    const plaintext = 'user@example.com';

    const stored = encryptField(FIELD, plaintext, keys);

    const buffer = Buffer.from(stored);
    expect(buffer.readUInt8(VERSION_OFFSET)).toBe(1);
    expect(buffer.readUInt8(KEY_ID_OFFSET)).toBe(7);
    expect(buffer.subarray(NONCE_OFFSET, NONCE_OFFSET + 12).byteLength).toBe(12);
    // ciphertext ‖ GCM tag: tag is always 16 bytes.
    expect(buffer.byteLength).toBe(1 + 1 + 12 + Buffer.byteLength(plaintext, 'utf8') + TAG_LENGTH);
  });

  it('is decryptable with the tagged key, AAD and nonce from the layout', () => {
    const keys = keyset('3');
    const plaintext = 'user@example.com';

    const stored = Buffer.from(encryptField(FIELD, plaintext, keys));

    const nonce = stored.subarray(NONCE_OFFSET, NONCE_OFFSET + 12);
    const tag = stored.subarray(stored.byteLength - TAG_LENGTH);
    const ciphertext = stored.subarray(NONCE_OFFSET + 12, stored.byteLength - TAG_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', keys[0]!.key, nonce, {
      authTagLength: TAG_LENGTH,
    });
    decipher.setAAD(Buffer.from(`users.email.${FIELD.id}`, 'utf8'));
    decipher.setAuthTag(tag);
    expect(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')).toBe(
      plaintext,
    );
  });

  it('uses the newest key of the keyset for writes', () => {
    const keys = keyset('1', '2', '9');

    const stored = Buffer.from(encryptField(FIELD, 'secret', keys));

    expect(stored.readUInt8(KEY_ID_OFFSET)).toBe(9);
  });

  it('never repeats a nonce: two encryptions differ but both decrypt', () => {
    const keys = keyset('1');
    const plaintext = 'same-value';

    const first = Buffer.from(encryptField(FIELD, plaintext, keys));
    const second = Buffer.from(encryptField(FIELD, plaintext, keys));

    expect(first.subarray(NONCE_OFFSET, NONCE_OFFSET + 12)).not.toEqual(
      second.subarray(NONCE_OFFSET, NONCE_OFFSET + 12),
    );
    expect(first.equals(second)).toBe(false);
    expect(decryptField(FIELD, first, keys).toString('utf8')).toBe(plaintext);
    expect(decryptField(FIELD, second, keys).toString('utf8')).toBe(plaintext);
  });

  it('binds the ciphertext to the exact table, column and id (AAD)', () => {
    const keys = keyset('1');
    const stored = Buffer.from(encryptField(FIELD, 'secret', keys));

    const sameTableOtherColumn: FieldRef = { table: 'users', column: 'dni', id: FIELD.id };
    const otherId: FieldRef = { table: 'users', column: 'email', id: randomUUID() };

    // Swapping rows (or columns) must fail authentication, not return data.
    expect(() => decryptField(sameTableOtherColumn, stored, keys)).toThrow(FieldCryptoError);
    expect(() => decryptField(otherId, stored, keys)).toThrow(FieldCryptoError);
  });

  it('rejects an empty keyset and key ids that do not fit the 1-byte field', () => {
    expect(() => encryptField(FIELD, 'secret', [])).toThrow(FieldCryptoError);
    expect(() => encryptField(FIELD, 'secret', keyset('256'))).toThrow(FieldCryptoError);
    expect(() => encryptField(FIELD, 'secret', keyset('legacy-key'))).toThrow(FieldCryptoError);
  });
});

describe('decryptField (accepts any configured key)', () => {
  it('round-trips the plaintext', () => {
    const keys = keyset('1');
    const plaintext = 'user@example.com';

    const stored = encryptField(FIELD, plaintext, keys);

    expect(decryptField(FIELD, stored, keys).toString('utf8')).toBe(plaintext);
  });

  it('decrypts data written by an older key while the keyset holds newer ones', () => {
    const oldKeys = keyset('1');
    const stored = encryptField(FIELD, 'old-write', oldKeys);

    // After rotation the configured keyset contains the old and the new key.
    const rotated = keyset('1', '2');
    expect(decryptField(FIELD, stored, rotated).toString('utf8')).toBe('old-write');
  });

  it('fails authentication on a tampered ciphertext', () => {
    const keys = keyset('1');
    const stored = Buffer.from(encryptField(FIELD, 'user@example.com', keys));
    stored[stored.byteLength - 1] ^= 0x01; // flip one bit of the tag

    expect(() => decryptField(FIELD, stored, keys)).toThrow(FieldCryptoError);
    expect(() => decryptField(FIELD, stored, keys)).toThrow(/auth/i);
  });

  it('fails authentication on a tampered nonce', () => {
    const keys = keyset('1');
    const stored = Buffer.from(encryptField(FIELD, 'user@example.com', keys));
    stored[NONCE_OFFSET] ^= 0x01;

    expect(() => decryptField(FIELD, stored, keys)).toThrow(FieldCryptoError);
  });

  it('rejects an unknown key id, an unsupported version and truncated data', () => {
    const keys = keyset('1', '2');
    const stored = Buffer.from(encryptField(FIELD, 'user@example.com', keys));

    const unknownId = Buffer.from(stored);
    unknownId[KEY_ID_OFFSET] = 200;
    expect(() => decryptField(FIELD, unknownId, keys)).toThrow(FieldCryptoError);

    const badVersion = Buffer.from(stored);
    badVersion[VERSION_OFFSET] = 2;
    expect(() => decryptField(FIELD, badVersion, keys)).toThrow(FieldCryptoError);

    expect(() => decryptField(FIELD, stored.subarray(0, 10), keys)).toThrow(FieldCryptoError);
  });

  it('rejects keysets without the tagged key id', () => {
    const onlyNew = keyset('2');
    const stored = encryptField(FIELD, 'user@example.com', onlyNew);
    const missingOld = keyset('3');

    expect(() => decryptField(FIELD, stored, missingOld)).toThrow(FieldCryptoError);
  });
});

describe('rotateField (old key → newest key)', () => {
  it('re-encrypts data from an old key to the newest key', () => {
    const oldKeys = keyset('1');
    const stored = encryptField(FIELD, 'user@example.com', oldKeys);
    const keys = keyset('1', '2');

    const rotated = Buffer.from(rotateField(FIELD, stored, keys));

    expect(rotated.readUInt8(KEY_ID_OFFSET)).toBe(2);
    expect(decryptField(FIELD, rotated, keys).toString('utf8')).toBe('user@example.com');
  });

  it('is idempotent: data already on the newest key is returned unchanged', () => {
    const keys = keyset('1', '2');
    const stored = encryptField(FIELD, 'user@example.com', keys);

    const rotated = rotateField(FIELD, stored, keys);

    expect(Buffer.from(rotated).equals(Buffer.from(stored))).toBe(true);
    // Running rotation twice changes nothing further.
    expect(Buffer.from(rotateField(FIELD, rotated, keys)).equals(Buffer.from(stored))).toBe(true);
  });

  it('propagates the decryption error for tampered input', () => {
    const tampered = Buffer.from(encryptField(FIELD, 'user@example.com', keyset('1')));
    tampered[NONCE_OFFSET + 13] ^= 0xff;

    expect(() => rotateField(FIELD, tampered, keyset('1', '2'))).toThrow(FieldCryptoError);
  });
});

describe('rotateBatch (pure, DB access stays outside)', () => {
  const keys = keyset('1', '2');
  const oldOnly = keyset('1');

  function row(id: string, values: Record<string, Uint8Array | null>): RotatableRow {
    return { id, values };
  }

  it('re-encrypts every column of every row to the newest key', () => {
    const emailA = encryptField({ table: 'users', column: 'email', id: 'a' }, 'a@x.com', oldOnly);
    const phoneA = encryptField({ table: 'users', column: 'phone', id: 'a' }, '600111222', oldOnly);
    const emailB = encryptField({ table: 'users', column: 'email', id: 'b' }, 'b@x.com', oldOnly);

    const rotated = rotateBatch(
      'users',
      [row('a', { email: emailA, phone: phoneA }), row('b', { email: emailB })],
      ['email', 'phone'],
      keys,
    );

    expect(rotated).toHaveLength(2);
    expect(Buffer.from(rotated[0]!.values['email']!).readUInt8(1)).toBe(2);
    expect(Buffer.from(rotated[0]!.values['phone']!).readUInt8(1)).toBe(2);
    expect(Buffer.from(rotated[1]!.values['email']!).readUInt8(1)).toBe(2);
    expect(
      decryptField(
        { table: 'users', column: 'email', id: 'a' },
        rotated[0]!.values['email']!,
        keys,
      ).toString('utf8'),
    ).toBe('a@x.com');
    expect(
      decryptField(
        { table: 'users', column: 'phone', id: 'a' },
        rotated[0]!.values['phone']!,
        keys,
      ).toString('utf8'),
    ).toBe('600111222');
    expect(
      decryptField(
        { table: 'users', column: 'email', id: 'b' },
        rotated[1]!.values['email']!,
        keys,
      ).toString('utf8'),
    ).toBe('b@x.com');
  });

  it('is idempotent: a replay returns identical values and empty columns stay null', () => {
    const email = encryptField({ table: 'users', column: 'email', id: 'a' }, 'a@x.com', oldOnly);
    const first = rotateBatch(
      'users',
      [row('a', { email, phone: null })],
      ['email', 'phone'],
      keys,
    );

    const second = rotateBatch('users', first, ['email', 'phone'], keys);

    expect(second[0]!.values['phone']).toBeNull();
    expect(Buffer.from(second[0]!.values['email']!).equals(Buffer.from(email))).toBe(false);
    expect(
      Buffer.from(second[0]!.values['email']!).equals(Buffer.from(first[0]!.values['email']!)),
    ).toBe(true);
  });

  it('aborts on a tampered value and does not fabricate output for that row', () => {
    const tampered = Buffer.from(
      encryptField({ table: 'users', column: 'email', id: 'a' }, 'a@x.com', oldOnly),
    );
    tampered[tampered.byteLength - 1] ^= 0xff;

    expect(() => rotateBatch('users', [row('a', { email: tampered })], ['email'], keys)).toThrow(
      FieldCryptoError,
    );
  });
});

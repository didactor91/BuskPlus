/**
 * T-104 · field cipher (TDD §9).
 *
 * Layout of the stored buffer (TDD §9, exact):
 *   `[version 1 B][keyId 1 B][nonce 12 B][ciphertext‖tag]`
 *
 * - AES-256-GCM, tag length 16, random 12-byte nonce per write.
 * - AAD = `tabla.columna.id`, so a ciphertext is bound to its row and column
 *   and cannot be swapped between rows, columns or tables.
 * - `keyset` is ordered oldest → newest; writes use the newest (last) entry,
 *   reads accept any configured key. Because the keyId is stored in 1 byte,
 *   every key id must be an integer between 0 and 255.
 * - Rotation re-encrypts a value from an old key to the newest key and is
 *   idempotent: values already written with the newest key are returned
 *   unchanged (batch rotation can be replayed safely).
 *
 * Keys never leave this module: they are not logged, not persisted and the
 * tests generate random keys at runtime.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { EncKey } from '../core/config';

const VERSION = 1;
const KEY_ID_MIN = 0;
const KEY_ID_MAX = 255;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const MIN_STORED_LENGTH = 1 + 1 + NONCE_LENGTH + TAG_LENGTH;

/** Identifies the row and column a field value belongs to (TDD §9 AAD). */
export interface FieldRef {
  readonly table: string;
  readonly column: string;
  readonly id: string;
}

export type FieldCryptoErrorCode =
  | 'empty_keyset'
  | 'invalid_key_id'
  | 'unknown_key_id'
  | 'unsupported_version'
  | 'invalid_ciphertext'
  | 'auth_failed';

export class FieldCryptoError extends Error {
  readonly code: FieldCryptoErrorCode;

  constructor(code: FieldCryptoErrorCode, message: string) {
    super(message);
    this.name = 'FieldCryptoError';
    this.code = code;
  }
}

function keyIdByte(id: string): number {
  const parsed = Number(id);
  if (!Number.isInteger(parsed) || parsed < KEY_ID_MIN || parsed > KEY_ID_MAX) {
    throw new FieldCryptoError(
      'invalid_key_id',
      `encryption key id "${id}" must be an integer between ${KEY_ID_MIN} and ${KEY_ID_MAX}`,
    );
  }
  return parsed;
}

/** The newest (last) key of the keyset is used for every write (TDD §9). */
function newestKey(keyset: readonly EncKey[]): { id: string; key: Uint8Array; byte: number } {
  const key = keyset.at(-1);
  if (key === undefined) {
    throw new FieldCryptoError('empty_keyset', 'APP_ENC_KEYS must contain at least one key');
  }
  return { id: key.id, key: key.key, byte: keyIdByte(key.id) };
}

/** AAD `tabla.columna.id` binds the ciphertext to its exact row and column. */
function aad(field: FieldRef): Buffer {
  return Buffer.from(`${field.table}.${field.column}.${field.id}`, 'utf8');
}

function findKey(keyset: readonly EncKey[], idByte: number): Uint8Array {
  const key = keyset.find((candidate) => keyIdByte(candidate.id) === idByte);
  if (key === undefined) {
    throw new FieldCryptoError(
      'unknown_key_id',
      `no configured encryption key with id "${idByte}"`,
    );
  }
  return key.key;
}

/** Encrypts `plaintext` with the newest key of `keyset` (TDD §9 layout). */
export function encryptField(
  field: FieldRef,
  plaintext: string | Uint8Array,
  keyset: readonly EncKey[],
): Buffer {
  const { key, byte } = newestKey(keyset);
  const nonce = randomBytes(NONCE_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_LENGTH });
  cipher.setAAD(aad(field));
  const ciphertext = Buffer.concat([cipher.update(asBytes(plaintext)), cipher.final()]);
  const tag = cipher.getAuthTag();

  const header = Buffer.allocUnsafe(1 + 1 + NONCE_LENGTH);
  header.writeUInt8(VERSION, 0);
  header.writeUInt8(byte, 1);
  nonce.copy(header, 2);
  return Buffer.concat([header, ciphertext, tag]);
}

/** Decrypts data written with any configured key of `keyset` (TDD §9). */
export function decryptField(
  field: FieldRef,
  stored: Uint8Array,
  keyset: readonly EncKey[],
): Buffer {
  const buffer = Buffer.from(stored.buffer, stored.byteOffset, stored.byteLength);
  if (buffer.byteLength < MIN_STORED_LENGTH) {
    throw new FieldCryptoError(
      'invalid_ciphertext',
      `stored field value must be at least ${MIN_STORED_LENGTH} bytes`,
    );
  }
  const version = buffer.readUInt8(0);
  if (version !== VERSION) {
    throw new FieldCryptoError(
      'unsupported_version',
      `unsupported field format version ${version}`,
    );
  }
  const idByte = buffer.readUInt8(1);
  const key = findKey(keyset, idByte);
  const nonce = buffer.subarray(2, 2 + NONCE_LENGTH);
  const tail = buffer.subarray(2 + NONCE_LENGTH);
  const tag = tail.subarray(tail.byteLength - TAG_LENGTH);
  const ciphertext = tail.subarray(0, tail.byteLength - TAG_LENGTH);

  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_LENGTH });
  decipher.setAAD(aad(field));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    // node:crypto gives no reason for GCM failures; never leak key material.
    throw new FieldCryptoError(
      'auth_failed',
      'field ciphertext failed authentication (tampered or wrong key/AAD)',
    );
  }
}

/**
 * Rotation: re-encrypts a stored value from its current key to the newest key
 * of `keyset`. Idempotent — a value already encrypted with the newest key is
 * returned unchanged, so batch rotation can be replayed safely.
 */
export function rotateField(
  field: FieldRef,
  stored: Uint8Array,
  keyset: readonly EncKey[],
): Buffer {
  if (
    Buffer.from(stored.buffer, stored.byteOffset, stored.byteLength).readUInt8(1) ===
    newestKey(keyset).byte
  ) {
    return Buffer.from(stored);
  }
  const plaintext = decryptField(field, stored, keyset);
  return encryptField(field, plaintext, keyset);
}

/** One row of a batch: its id and the stored value (or absence) per column. */
export interface RotatableRow {
  readonly id: string;
  /** Column name → stored ciphertext, or `null` when the column is empty. */
  readonly values: Readonly<Record<string, Uint8Array | null>>;
}

/**
 * Batch rotation (TDD §9: "re-cifrado por lotes"): re-encrypts the given
 * columns of the given rows to the newest key. Pure — the caller owns reading
 * the rows and writing the returned values back, so no DB access lives here.
 *
 * Idempotent: values already on the newest key are returned unchanged and
 * empty (`null`) columns stay `null`, so the batch can be replayed safely
 * while the old key is still configured; retire the old key afterwards.
 * A tampered value aborts the batch with its decryption error.
 */
export function rotateBatch(
  table: string,
  rows: readonly RotatableRow[],
  columns: readonly string[],
  keyset: readonly EncKey[],
): readonly RotatableRow[] {
  return rows.map((row) => {
    const values: Record<string, Uint8Array | null> = {};
    for (const column of columns) {
      const stored = row.values[column];
      values[column] =
        stored === null || stored === undefined
          ? null
          : rotateField({ table, column, id: row.id }, stored, keyset);
    }
    return { id: row.id, values };
  });
}

function asBytes(value: string | Uint8Array): Buffer {
  return typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value);
}

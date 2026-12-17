/**
 * Optional encryption for client backups (TDD §9): WebCrypto PBKDF2-SHA256
 * with ≥ 600 000 iterations and AES-GCM; salt and nonce (iv) travel in the
 * header of a JSON envelope, so the ciphertext is self-describing and the
 * payload stays a JSON file. The crypto provider is injectable so tests can
 * pin Node's webcrypto; browsers use `globalThis.crypto` by default.
 */

export const BACKUP_CRYPTO_APP = 'buskplu';
export const BACKUP_CRYPTO_KIND = 'backup-encrypted';
export const PBKDF2_ITERATIONS = 600_000;

export interface CryptoProvider {
  readonly subtle: SubtleCrypto;
  getRandomValues(array: Uint8Array): Uint8Array;
}

export interface EncryptedEnvelope {
  readonly app: typeof BACKUP_CRYPTO_APP;
  readonly v: number;
  readonly kind: typeof BACKUP_CRYPTO_KIND;
  readonly enc: {
    readonly kdf: 'PBKDF2-SHA256';
    readonly iterations: number;
    readonly salt: string;
    readonly iv: string;
    readonly data: string;
  };
}

/**
 * Typed application error (AGENTS rule 4): carries a stable machine `code`
 * plus the RFC 9457 problem fields (`type`, `title`, `status`).
 */
export class BackupCryptoError extends Error {
  readonly type = 'about:blank';
  readonly code: string;
  readonly title: string;
  readonly status: number;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BackupCryptoError';
    this.code = code;
    this.title = message;
    this.status = 400;
  }
}

/** Default provider: the platform crypto when WebCrypto subtle is available. */
export const defaultCryptoProvider = (): CryptoProvider | null => {
  const crypto = globalThis.crypto as Crypto | undefined;
  if (crypto === undefined || crypto.subtle === undefined) return null;
  return crypto as CryptoProvider;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

export const isEncryptedBackup = (value: unknown): boolean => {
  if (!isObject(value)) return false;
  if (value['app'] !== BACKUP_CRYPTO_APP || value['kind'] !== BACKUP_CRYPTO_KIND) return false;
  const enc = value['enc'];
  return isObject(enc) && typeof enc['data'] === 'string';
};

const toBase64 = (bytes: Uint8Array<ArrayBuffer>): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const fromBase64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

const fromUtf8 = (bytes: ArrayBuffer): string => new TextDecoder().decode(bytes);

const deriveKey = async (
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  provider: CryptoProvider,
  usage: KeyUsage[],
): Promise<CryptoKey> => {
  const base = await provider.subtle.importKey('raw', utf8(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return provider.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
};

export const encryptJson = async (
  value: unknown,
  passphrase: string,
  provider: CryptoProvider | null = defaultCryptoProvider(),
): Promise<string> => {
  if (provider === null) {
    throw new BackupCryptoError(
      'backup.crypto.unavailable',
      'La cifra no está disponible en este navegador.',
    );
  }
  const salt = provider.getRandomValues(new Uint8Array(16)) as Uint8Array<ArrayBuffer>;
  const iv = provider.getRandomValues(new Uint8Array(12)) as Uint8Array<ArrayBuffer>;
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS, provider, ['encrypt']);
  const cipher = await provider.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    utf8(JSON.stringify(value)),
  );
  const envelope: EncryptedEnvelope = {
    app: BACKUP_CRYPTO_APP,
    v: 1,
    kind: BACKUP_CRYPTO_KIND,
    enc: {
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      data: toBase64(new Uint8Array(cipher)),
    },
  };
  return JSON.stringify(envelope);
};

export const decryptJson = async (
  text: string,
  passphrase: string,
  provider: CryptoProvider | null = defaultCryptoProvider(),
): Promise<unknown> => {
  if (provider === null) {
    throw new BackupCryptoError(
      'backup.crypto.unavailable',
      'La cifra no está disponible en este navegador.',
    );
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(text) as unknown;
  } catch {
    throw new BackupCryptoError('backup.crypto.format', 'El archivo cifrado no es un JSON válido.');
  }
  if (!isEncryptedBackup(envelope)) {
    throw new BackupCryptoError(
      'backup.crypto.format',
      'El archivo no lleva la cabecera de copia cifrada.',
    );
  }
  const enc = (envelope as EncryptedEnvelope)['enc'];
  const iterations =
    typeof enc['iterations'] === 'number' &&
    Number.isInteger(enc['iterations']) &&
    enc['iterations'] >= 1
      ? enc['iterations']
      : 0;
  if (iterations === 0) {
    throw new BackupCryptoError('backup.crypto.format', 'Iteraciones de derivación no válidas.');
  }
  let salt: Uint8Array<ArrayBuffer>;
  let iv: Uint8Array<ArrayBuffer>;
  let data: Uint8Array<ArrayBuffer>;
  try {
    salt = fromBase64(enc['salt']);
    iv = fromBase64(enc['iv']);
    data = fromBase64(enc['data']);
  } catch {
    throw new BackupCryptoError('backup.crypto.format', 'Cabecera de copia cifrada no válida.');
  }
  let key: CryptoKey;
  try {
    key = await deriveKey(passphrase, salt, iterations, provider, ['decrypt']);
  } catch {
    throw new BackupCryptoError(
      'backup.crypto.key',
      'No se pudo derivar la clave con esa contraseña.',
    );
  }
  let plain: ArrayBuffer;
  try {
    plain = await provider.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch {
    // AES-GCM fails closed on a wrong passphrase or tampered payload.
    throw new BackupCryptoError(
      'backup.crypto.passphrase',
      'Contraseña incorrecta o copia dañada.',
    );
  }
  try {
    return JSON.parse(fromUtf8(plain)) as unknown;
  } catch {
    throw new BackupCryptoError(
      'backup.crypto.format',
      'La copia descifrada no es un JSON válido.',
    );
  }
};

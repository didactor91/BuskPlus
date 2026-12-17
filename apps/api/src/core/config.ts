/**
 * Validated configuration (TDD §6): the environment is parsed with zod at
 * startup; an invalid environment throws a `ConfigError` listing every
 * offending variable, so the process never starts with silent defaults.
 */
import { z } from 'zod';

export interface EncKey {
  /** Stable key id used to tag ciphertext (TDD §9: `[version][keyId][nonce][ct]`). */
  readonly id: string;
  /** Raw 32-byte AES-256 key. */
  readonly key: Uint8Array;
}

export type NodeEnv = 'development' | 'test' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

export interface AppConfig {
  readonly port: number;
  readonly host: string;
  readonly nodeEnv: NodeEnv;
  readonly logLevel: LogLevel;
  readonly databaseUrl?: string;
  readonly appEncKeys: readonly EncKey[];
  /** Blind index key for exact-match search over encrypted fields (TDD §9). */
  readonly appBidxKey?: Uint8Array;
}

const PORT_SCHEMA = z.string().transform((value, ctx) => {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    ctx.addIssue({
      code: 'custom',
      message: 'must be an integer between 1 and 65535',
    });
    return z.NEVER;
  }
  return port;
});

const ENC_KEYS_SCHEMA = z.string().transform((value, ctx): readonly EncKey[] => {
  const keys: EncKey[] = [];
  const seenIds = new Set<string>();
  for (const part of value.split(',')) {
    const separator = part.indexOf(':');
    if (separator <= 0) {
      ctx.addIssue({
        code: 'custom',
        message: `each key must be "id:base64key", got "${part}"`,
      });
      return z.NEVER;
    }
    const id = part.slice(0, separator);
    const base64 = part.slice(separator + 1);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      ctx.addIssue({ code: 'custom', message: `key "${id}" is not valid base64` });
      return z.NEVER;
    }
    const key = Buffer.from(base64, 'base64');
    if (key.byteLength !== 32) {
      ctx.addIssue({
        code: 'custom',
        message: `key "${id}" must decode to 32 bytes (AES-256), got ${key.byteLength}`,
      });
      return z.NEVER;
    }
    if (seenIds.has(id)) {
      ctx.addIssue({ code: 'custom', message: `duplicate key id "${id}"` });
      return z.NEVER;
    }
    seenIds.add(id);
    keys.push({ id, key: new Uint8Array(key) });
  }
  return keys;
});

const BIDX_KEY_SCHEMA = z.string().transform((value, ctx): Uint8Array => {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    ctx.addIssue({ code: 'custom', message: 'APP_BIDX_KEY is not valid base64' });
    return z.NEVER;
  }
  const key = Buffer.from(value, 'base64');
  if (key.byteLength !== 32) {
    ctx.addIssue({
      code: 'custom',
      message: `APP_BIDX_KEY must decode to 32 bytes (HMAC-SHA256), got ${key.byteLength}`,
    });
    return z.NEVER;
  }
  return new Uint8Array(key);
});

const envSchema = z.object({
  PORT: PORT_SCHEMA,
  HOST: z.string().min(1).default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, 'must be a PostgreSQL connection URL')
    .optional(),
  APP_ENC_KEYS: ENC_KEYS_SCHEMA.default([]),
  APP_BIDX_KEY: BIDX_KEY_SCHEMA.optional(),
});

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join('.');
      return `- ${path.length > 0 ? path : '(env)'}: ${issue.message}`;
    })
    .join('\n');
}

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${formatIssues(result.error)}`);
  }
  const data = result.data;
  if (data.NODE_ENV === 'production') {
    const missing: string[] = [];
    if (data.DATABASE_URL === undefined) missing.push('DATABASE_URL');
    if (data.APP_ENC_KEYS.length === 0) missing.push('APP_ENC_KEYS');
    if (data.APP_BIDX_KEY === undefined) missing.push('APP_BIDX_KEY');
    if (missing.length > 0) {
      throw new ConfigError(
        `Invalid environment configuration:\n${missing
          .map((name) => `- ${name}: required in production`)
          .join('\n')}`,
      );
    }
  }
  return {
    port: data.PORT,
    host: data.HOST,
    nodeEnv: data.NODE_ENV,
    logLevel: data.LOG_LEVEL,
    databaseUrl: data.DATABASE_URL,
    appEncKeys: data.APP_ENC_KEYS,
    appBidxKey: data.APP_BIDX_KEY,
  };
}

/** Reads and validates the real process environment. Throws `ConfigError`. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return parseConfig(env);
}

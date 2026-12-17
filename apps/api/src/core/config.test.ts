/**
 * T-101 · config: environment parsing validated with zod at startup (TDD §6).
 * An invalid environment must reject startup with a clear, actionable error.
 */
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig, type AppConfig } from './config';

const VALID_ENV: Record<string, string | undefined> = {
  PORT: '3000',
  NODE_ENV: 'test',
  LOG_LEVEL: 'info',
};

const AES_256_KEY_BASE64 = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='; // 32 bytes

describe('parseConfig (valid environment)', () => {
  it('parses the required variables', () => {
    const config = parseConfig(VALID_ENV);

    expect(config.port).toBe(3000);
    expect(config.nodeEnv).toBe('test');
    expect(config.logLevel).toBe('info');
    expect(config.databaseUrl).toBeUndefined();
    expect(config.appEncKeys).toEqual([]);
  });

  it('parses an optional PostgreSQL URL into databaseUrl', () => {
    const config = parseConfig({ ...VALID_ENV, DATABASE_URL: 'postgresql://db:5432/buskplu' });
    expect(config.databaseUrl).toBe('postgresql://db:5432/buskplu');
  });

  it('accepts optional encryption keys with the TDD §9 `id:base64` shape', () => {
    const config: AppConfig = parseConfig({
      ...VALID_ENV,
      APP_ENC_KEYS: `1:${AES_256_KEY_BASE64}`,
    });

    expect(config.appEncKeys).toHaveLength(1);
    expect(config.appEncKeys[0]?.id).toBe('1');
    expect(config.appEncKeys[0]?.key).toBeInstanceOf(Uint8Array);
    expect(config.appEncKeys[0]?.key.byteLength).toBe(32);
  });

  it('defaults HOST to 0.0.0.0', () => {
    const config = parseConfig(VALID_ENV);
    expect(config.host).toBe('0.0.0.0');
  });
});

describe('parseConfig (invalid environment blocks startup)', () => {
  const invalidCases: ReadonlyArray<{ name: string; env: Record<string, string | undefined> }> = [
    { name: 'missing PORT', env: { NODE_ENV: 'test', LOG_LEVEL: 'info' } },
    { name: 'non-numeric PORT', env: { ...VALID_ENV, PORT: 'abc' } },
    { name: 'out-of-range PORT', env: { ...VALID_ENV, PORT: '70000' } },
    { name: 'missing NODE_ENV', env: { PORT: '3000', LOG_LEVEL: 'info' } },
    { name: 'unknown NODE_ENV', env: { ...VALID_ENV, NODE_ENV: 'staging' } },
    { name: 'missing LOG_LEVEL', env: { PORT: '3000', NODE_ENV: 'test' } },
    { name: 'unknown LOG_LEVEL', env: { ...VALID_ENV, LOG_LEVEL: 'verbose' } },
    { name: 'non-PostgreSQL DATABASE_URL', env: { ...VALID_ENV, DATABASE_URL: 'mysql://db' } },
    {
      name: 'malformed APP_ENC_KEYS entry',
      env: { ...VALID_ENV, APP_ENC_KEYS: AES_256_KEY_BASE64 },
    },
    {
      name: 'APP_ENC_KEYS wrong key size',
      env: { ...VALID_ENV, APP_ENC_KEYS: '1:AAAA' },
    },
    {
      name: 'APP_ENC_KEYS not valid base64',
      env: { ...VALID_ENV, APP_ENC_KEYS: '1:not*base64!' },
    },
    {
      name: 'duplicate APP_ENC_KEYS ids',
      env: {
        ...VALID_ENV,
        APP_ENC_KEYS: `1:${AES_256_KEY_BASE64},1:${AES_256_KEY_BASE64}`,
      },
    },
  ];

  for (const { name, env } of invalidCases) {
    it(`rejects ${name} with a ConfigError naming the variable`, () => {
      try {
        parseConfig(env);
        expect.unreachable(`parseConfig should have rejected: ${name}`);
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toMatch(/invalid environment configuration/i);
      }
    });
  }

  it('names the offending variable in the error message', () => {
    expect(() => parseConfig({ ...VALID_ENV, PORT: 'abc' })).toThrow(/PORT/);
    expect(() => parseConfig({ ...VALID_ENV, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});

describe('parseConfig (production fail-fast)', () => {
  const PROD_BASE = {
    PORT: '3000',
    NODE_ENV: 'production',
    LOG_LEVEL: 'info',
    DATABASE_URL: 'postgresql://db:5432/buskplu',
    APP_ENC_KEYS: `1:${AES_256_KEY_BASE64}`,
    APP_BIDX_KEY: AES_256_KEY_BASE64,
  };

  it('accepts a complete production environment', () => {
    const config = parseConfig(PROD_BASE);
    expect(config.nodeEnv).toBe('production');
    expect(config.appEncKeys).toHaveLength(1);
    expect(config.appBidxKey?.byteLength).toBe(32);
  });

  it.each(['DATABASE_URL', 'APP_ENC_KEYS', 'APP_BIDX_KEY'])(
    'rejects production without %s and names it',
    (variable) => {
      const env: Record<string, string | undefined> = { ...PROD_BASE };
      delete env[variable];
      expect(() => parseConfig(env)).toThrow(ConfigError);
      expect(() => parseConfig(env)).toThrow(new RegExp(variable));
    },
  );
});

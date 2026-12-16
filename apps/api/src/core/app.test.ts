/**
 * T-101 · app: Fastify factory (TDD §6) — structured pino logging with
 * request_id, §9 baseline security headers, single problem+json error
 * handler, and healthz/readyz with a pluggable readiness registry (§11).
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import { buildApp } from './app';
import { parseConfig, type AppConfig } from './config';
import { AppError } from './errors';

const execFileAsync = promisify(execFile);

const env = parseConfig({ PORT: '3000', NODE_ENV: 'test', LOG_LEVEL: 'error' });
const testLogger = pino({ level: 'silent' });

function makeApp(overrides?: Partial<AppConfig>): FastifyInstance {
  return buildApp({ ...env, ...overrides }, { logger: testLogger });
}

describe('GET /healthz (liveness, TDD §11)', () => {
  it('returns 200 JSON with status ok', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.json()).toMatchObject({ status: 'ok' });
  });
});

describe('GET /readyz (readiness, TDD §11)', () => {
  it('returns 200 with no checks registered (T-100 registers the DB check later)', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', checks: {} });
  });

  it('returns 200 when every registered check passes', async () => {
    const app = makeApp();
    app.readiness.register('db', () => undefined);

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', checks: { db: { status: 'ok' } } });
  });

  it('returns 503 problem+json when a check fails', async () => {
    const app = makeApp();
    app.readiness.register('db', () => {
      throw new Error('connection refused');
    });

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(503);
    expect(response.headers['content-type']).toContain('application/problem+json');
    const body = response.json();
    expect(body.status).toBe(503);
    expect(body.code).toBe('NOT_READY');
    expect(body.checks).toMatchObject({ db: { status: 'unavailable' } });
  });

  it('stringifies a non-Error failure of a check', async () => {
    const app = makeApp();
    app.readiness.register('db', () => {
      throw 'connection refused'; // legacy throw of a plain value
    });

    const response = await app.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      code: 'NOT_READY',
      checks: { db: { status: 'unavailable', error: 'connection refused' } },
    });
  });
});

describe('single error handler → application/problem+json (TDD §6, §8)', () => {
  it('serializes a thrown AppError with stable code, status and type', async () => {
    const app = makeApp();
    app.get('/boom', async () => {
      throw new AppError({
        code: 'TEAPOT',
        status: 418,
        title: 'I am a teapot',
        detail: 'short and stout',
      });
    });

    const response = await app.inject({ method: 'GET', url: '/boom' });

    expect(response.statusCode).toBe(418);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({
      type: 'about:blank',
      title: 'I am a teapot',
      status: 418,
      code: 'TEAPOT',
      detail: 'short and stout',
    });
  });

  it('maps unknown routes to a 404 problem with the NOT_FOUND code', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/nope' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({
      type: 'about:blank',
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('maps unexpected errors to a 500 problem that leaks no internals', async () => {
    const app = makeApp();
    app.get('/crash', async () => {
      throw new Error('secret stack detail');
    });

    const response = await app.inject({ method: 'GET', url: '/crash' });

    expect(response.statusCode).toBe(500);
    expect(response.headers['content-type']).toContain('application/problem+json');
    const body = response.json();
    expect(body).toMatchObject({ type: 'about:blank', status: 500, code: 'INTERNAL_ERROR' });
    expect(JSON.stringify(body)).not.toContain('secret stack detail');
    expect(body.detail).toBeUndefined();
    expect(body.stack).toBeUndefined();
  });

  it('answers an opaque 500 when the problem document itself fails validation (e.g. empty code)', async () => {
    const app = makeApp();
    app.get('/empty-code', async () => {
      throw new AppError({ code: '', status: 418, title: 'Teapot' });
    });

    const response = await app.inject({ method: 'GET', url: '/empty-code' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      type: 'about:blank',
      status: 500,
      title: 'Internal Server Error',
      code: 'INTERNAL_ERROR',
    });
  });
});

describe('baseline security headers (TDD §9)', () => {
  it('sets nosniff, referrer, permissions-policy and a strict CSP without unsafe-inline', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(String(response.headers['permissions-policy'])).toContain('camera=');
    const csp = String(response.headers['content-security-policy']);
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('works without an injected logger (builds its own from the config)', async () => {
    const app = buildApp(env); // no options at all

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });
  });
});

describe('per-request request_id', () => {
  it('echoes a generated request id in the X-Request-Id header', async () => {
    const app = makeApp();

    const response = await app.inject({ method: 'GET', url: '/healthz' });

    const requestId = response.headers['x-request-id'];
    expect(typeof requestId).toBe('string');
    expect(String(requestId).length).toBeGreaterThanOrEqual(16);
  });
});

describe('process entry (apps/api/src/index.ts)', () => {
  const entryPath = path.resolve(process.cwd(), 'apps/api/src/index.ts');

  it('exits non-zero with a clear message when the environment is invalid', async () => {
    const failure = await execFileAsync(process.execPath, ['--import', 'tsx', entryPath], {
      env: { ...process.env, PORT: 'not-a-port' },
      cwd: process.cwd(),
    }).then(
      () => null,
      (error: { code?: number; stderr?: string }) => error,
    );

    expect(failure).not.toBeNull();
    expect(failure?.code).toBe(1);
    expect(String(failure?.stderr)).toMatch(/invalid environment configuration/i);
    expect(String(failure?.stderr)).toMatch(/PORT/i);
  });
});

describe('trustProxy (one reverse-proxy hop)', () => {
  it('takes request.ip from the forwarded client address and keeps direct calls', async () => {
    const app = makeApp();
    app.get('/client-ip', async (request) => ({ ip: request.ip }));

    const forwarded = await app.inject({
      method: 'GET',
      url: '/client-ip',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    expect(forwarded.json()).toEqual({ ip: '203.0.113.7' });

    const direct = await app.inject({ method: 'GET', url: '/client-ip' });
    expect(direct.json()).toEqual({ ip: '127.0.0.1' });
  });
});

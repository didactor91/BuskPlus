/**
 * T-102 · CSRF guard (TDD §9: custom header plus origin check on mutating
 * methods).
 */
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { toProblemDocument } from '../core/problem';
import { CSRF_COOKIE_NAME } from './cookies';
import { CSRF_TOKEN_HEADER, csrfGuard } from './csrf';

function makeApp() {
  const app = Fastify();
  app.addHook('onRequest', csrfGuard());
  app.setErrorHandler((error, request, reply) => {
    const problem = toProblemDocument(error, request.id);
    void reply.status(problem.status).type('application/problem+json').send(problem);
  });
  app.get('/read', async () => ({ ok: true }));
  app.post('/write', async () => ({ ok: true }));
  return app;
}

describe('CSRF guard (TDD §9)', () => {
  it('lets read methods pass without the header', async () => {
    const response = await makeApp().inject({ method: 'GET', url: '/read' });

    expect(response.statusCode).toBe(200);
  });

  it('rejects a mutating request without the custom header', async () => {
    const response = await makeApp().inject({ method: 'POST', url: '/write' });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ status: 403, code: 'CSRF_FAILED' });
  });

  it('accepts a mutating request with the header and no origin', async () => {
    const response = await makeApp().inject({
      method: 'POST',
      url: '/write',
      headers: { [CSRF_TOKEN_HEADER]: 'token' },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects a cross-site origin even with the header', async () => {
    const response = await makeApp().inject({
      method: 'POST',
      url: '/write',
      headers: {
        [CSRF_TOKEN_HEADER]: 'token',
        origin: 'https://evil.example',
        host: 'api.buskplu.test',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('CSRF_FAILED');
  });

  it('accepts a same-origin request with the header (http and https)', async () => {
    for (const scheme of ['http', 'https']) {
      const response = await makeApp().inject({
        method: 'POST',
        url: '/write',
        headers: {
          [CSRF_TOKEN_HEADER]: 'token',
          origin: `${scheme}://api.buskplu.test`,
          host: 'api.buskplu.test',
        },
      });

      expect(response.statusCode).toBe(200);
    }
  });
  it('rejects a header that does not match the CSRF cookie', async () => {
    const response = await makeApp().inject({
      method: 'POST',
      url: '/write',
      headers: { [CSRF_TOKEN_HEADER]: 'token', cookie: `${CSRF_COOKIE_NAME}=other` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('CSRF_FAILED');
  });

  it('accepts a header that matches the CSRF cookie among other cookies', async () => {
    const response = await makeApp().inject({
      method: 'POST',
      url: '/write',
      headers: {
        [CSRF_TOKEN_HEADER]: 'token',
        cookie: `buskplu_session=abc; ${CSRF_COOKIE_NAME}=token`,
      },
    });

    expect(response.statusCode).toBe(200);
  });
});

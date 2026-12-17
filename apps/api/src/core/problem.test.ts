/**
 * T-101 · problem+json mapping (TDD §6, RFC 9457). Unit-tested pure: every
 * branch class of `toProblem`/`toProblemDocument` — AppError passthrough,
 * Fastify-like errors with a `statusCode`, degenerate thrown values and the
 * 5xx opacity rule — maps to an observable shape.
 */
import { describe, expect, it } from 'vitest';

import { AppError } from './errors';
import { toProblem, toProblemDocument } from './problem';

describe('toProblem — AppError passthrough', () => {
  it('carries the code, status, title and detail of the AppError', () => {
    const mapped = toProblem(
      new AppError({ code: 'CLIENT_EXISTS', status: 409, title: 'Conflict', detail: 'dup' }),
    );
    expect(mapped).toEqual({
      status: 409,
      code: 'CLIENT_EXISTS',
      title: 'Conflict',
      detail: 'dup',
    });
  });
});

describe('toProblem — Fastify-like errors (object with statusCode)', () => {
  it('keeps a 4xx statusCode, its code and the message as detail', () => {
    const failure = Object.assign(new Error('body must be JSON'), {
      statusCode: 400,
      code: 'FST_ERR_VALIDATION',
    });
    expect(toProblem(failure)).toEqual({
      status: 400,
      code: 'FST_ERR_VALIDATION',
      detail: 'body must be JSON',
    });
  });

  it('never leaks the message of a 5xx', () => {
    const failure = Object.assign(new Error('db connection refused'), {
      statusCode: 503,
      code: 'ECONNREFUSED',
    });
    const mapped = toProblem(failure);
    expect(mapped.status).toBe(503);
    expect(mapped.code).toBe('ECONNREFUSED');
    expect(mapped.detail).toBeUndefined();
  });

  it('defaults the code to INTERNAL_ERROR when the error has none', () => {
    const failure = Object.assign(new Error('no code'), { statusCode: 404 });
    expect(toProblem(failure)).toEqual({ status: 404, code: 'INTERNAL_ERROR', detail: 'no code' });
  });

  it('rejects an empty-string code and keeps INTERNAL_ERROR', () => {
    const failure = Object.assign(new Error('empty code'), { statusCode: 400, code: '' });
    expect(toProblem(failure)).toEqual({
      status: 400,
      code: 'INTERNAL_ERROR',
      detail: 'empty code',
    });
  });

  it('rejects a non-string code and keeps INTERNAL_ERROR', () => {
    const failure = Object.assign(new Error('numeric code'), { statusCode: 400, code: 42 });
    expect(toProblem(failure)).toEqual({
      status: 400,
      code: 'INTERNAL_ERROR',
      detail: 'numeric code',
    });
  });

  it('degrades a non-numeric statusCode to a 500 and keeps the stable code', () => {
    const failure = { statusCode: '500', code: 'WEIRD' };
    expect(toProblem(failure)).toEqual({ status: 500, code: 'WEIRD' });
  });

  it('degrades an out-of-range statusCode to a 500 and keeps the stable code', () => {
    for (const badStatus of [300, 399, 600, 700]) {
      expect(toProblem({ statusCode: badStatus, code: 'RANGE' })).toEqual({
        status: 500,
        code: 'RANGE',
      });
    }
  });

  it('degrades a non-integer statusCode to a 500 and keeps the stable code', () => {
    expect(toProblem({ statusCode: 404.5, code: 'RANGE' })).toEqual({ status: 500, code: 'RANGE' });
  });

  it('keeps a 4xx detail even without an Error instance', () => {
    const failure = { statusCode: 422, code: 'UNPROCESSABLE', note: 'plain object' };
    expect(toProblem(failure)).toEqual({ status: 422, code: 'UNPROCESSABLE' });
  });
});

describe('toProblem — thrown values without statusCode stay opaque', () => {
  it('maps a thrown string to an opaque 500', () => {
    expect(toProblem('secret detail')).toEqual({ status: 500, code: 'INTERNAL_ERROR' });
  });

  it('maps null to an opaque 500', () => {
    expect(toProblem(null)).toEqual({ status: 500, code: 'INTERNAL_ERROR' });
  });

  it('maps a plain object without statusCode to an opaque 500 (no leak)', () => {
    expect(toProblem({ password: 'hunter2' })).toEqual({ status: 500, code: 'INTERNAL_ERROR' });
  });

  it('maps a plain Error to an opaque 500 (detail must not leak)', () => {
    const mapped = toProblem(new Error('secret stack detail'));
    expect(mapped).toEqual({ status: 500, code: 'INTERNAL_ERROR' });
    expect(mapped.detail).toBeUndefined();
  });
});

describe('toProblemDocument', () => {
  it('builds the RFC 9457 document with title fallback and request id', () => {
    const document = toProblemDocument(
      Object.assign(new Error('bad input'), { statusCode: 400, code: 'BAD_INPUT' }),
      'req-123',
    );
    expect(document).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      code: 'BAD_INPUT',
      detail: 'bad input',
      request_id: 'req-123',
    });
  });

  it('prefers the AppError title over the status title', () => {
    const document = toProblemDocument(
      new AppError({ code: 'TEAPOT', status: 418, title: 'I am a teapot' }),
      'req-1',
    );
    expect(document.title).toBe('I am a teapot');
    expect(document.status).toBe(418);
    expect(document.detail).toBeUndefined();
  });

  it('uses the status title when the error carries no title', () => {
    const document = toProblemDocument(new AppError({ code: 'X', status: 409 }), 'req-2');
    expect(document.title).toBe('Conflict');
  });

  it('degrades a degenerate status to an opaque 500 document, keeping the stable code', () => {
    const document = toProblemDocument({ statusCode: 600, code: 'RANGE' }, 'req-3');
    expect(document.status).toBe(500);
    expect(document.title).toBe('Internal Server Error');
    expect(document.code).toBe('RANGE');
    expect(document.detail).toBeUndefined();
  });

  it('omits detail when there is none (4xx without Error, thrown value)', () => {
    const document = toProblemDocument('thrown string', 'req-4');
    expect(document).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'INTERNAL_ERROR',
      request_id: 'req-4',
    });
    expect('detail' in document).toBe(false);
  });
});

/**
 * T-101/T-200 · application error contracts (TDD §6): stable `code`, HTTP
 * `status`, optional human `title`/`detail`. Unit-tested pure (no HTTP, no
 * DB): the exact message fallback chain and the title lookup are observable
 * behavior of every problem+json response.
 */
import { describe, expect, it } from 'vitest';

import { AppError, statusTitle } from './errors';

describe('statusTitle', () => {
  it('returns the RFC 9457 title of known statuses', () => {
    expect(statusTitle(400)).toBe('Bad Request');
    expect(statusTitle(404)).toBe('Not Found');
    expect(statusTitle(418)).toBe('Error'); // not in the table → generic
    expect(statusTitle(429)).toBe('Too Many Requests');
    expect(statusTitle(500)).toBe('Internal Server Error');
  });

  it('answers "Error" for statuses outside the table', () => {
    for (const status of [200, 302, 418, 600, 999]) {
      expect(statusTitle(status)).toBe('Error');
    }
  });
});

describe('AppError message fallback (detail ?? title ?? code)', () => {
  it('keeps the detail as the message when both title and detail exist', () => {
    const error = new AppError({ code: 'X', status: 409, title: 'Conflict', detail: 'A detail' });
    expect(error.message).toBe('A detail');
    expect(error.title).toBe('Conflict');
    expect(error.detail).toBe('A detail');
    expect(error.code).toBe('X');
    expect(error.status).toBe(409);
    expect(error.name).toBe('AppError');
  });

  it('falls back to the title when there is no detail', () => {
    const error = new AppError({ code: 'NOT_FOUND', status: 404, title: 'Not Found' });
    expect(error.message).toBe('Not Found');
    expect(error.title).toBe('Not Found');
    expect(error.detail).toBeUndefined();
  });

  it('falls back to the code when neither detail nor title exist', () => {
    const error = new AppError({ code: 'TEAPOT', status: 418 });
    expect(error.message).toBe('TEAPOT');
    expect(error.title).toBeUndefined();
    expect(error.detail).toBeUndefined();
  });

  it('is an Error, so it propagates through normal error handling', () => {
    const error = new AppError({ code: 'BOOM', status: 500, title: 'Boom', detail: 'exploded' });
    expect(error).toBeInstanceOf(Error);
    expect(() => {
      throw error;
    }).toThrow(AppError);
  });
});

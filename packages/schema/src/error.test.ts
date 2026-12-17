import { describe, expect, expectTypeOf, it } from 'vitest';
import { appErrorSchema, problemSchema, type AppError } from './error';

const validAppError = {
  type: 'https://buskplu.example/errors/store-not-found',
  title: 'Store not found',
  status: 404,
  detail: 'No store with shop code 999.',
  instance: '/api/v1/stores/999',
  code: 'store_not_found',
};

describe('appErrorSchema', () => {
  it('accepts a full problem+json application error with its stable code', () => {
    const parsed = appErrorSchema.parse(validAppError);
    expect(parsed.code).toBe('store_not_found');
    expect(parsed.title).toBe('Store not found');
  });

  it('preserves RFC 9457 extension members', () => {
    const parsed = appErrorSchema.parse({
      ...validAppError,
      invalidParams: [{ field: 'shopCode' }],
    });
    expect(parsed.invalidParams).toEqual([{ field: 'shopCode' }]);
  });

  it('defaults type to about:blank when omitted', () => {
    const parsed = appErrorSchema.parse({
      title: 'Forbidden',
      status: 403,
      code: 'forbidden',
    });
    expect(parsed.type).toBe('about:blank');
    expect(parsed.detail).toBeUndefined();
    expect(parsed.instance).toBeUndefined();
  });

  it('rejects a missing or empty stable code', () => {
    const withoutCode: Record<string, unknown> = { ...validAppError };
    delete withoutCode.code;
    expect(appErrorSchema.safeParse(withoutCode).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...validAppError, code: '' }).success).toBe(false);
  });

  it('rejects statuses outside the 4xx-5xx error range', () => {
    expect(appErrorSchema.safeParse({ ...validAppError, status: 200 }).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...validAppError, status: 600 }).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...validAppError, status: 404.5 }).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...validAppError, status: 500 }).success).toBe(true);
  });

  it('rejects an empty title', () => {
    expect(appErrorSchema.safeParse({ ...validAppError, title: '' }).success).toBe(false);
  });

  it('exposes the inferred types', () => {
    expectTypeOf<AppError['code']>().toEqualTypeOf<string>();
    expectTypeOf<AppError['status']>().toEqualTypeOf<number>();
  });
});

describe('problemSchema (RFC 9457 base document)', () => {
  it('accepts a problem document without the application extension', () => {
    const plain: Record<string, unknown> = { ...validAppError };
    delete plain.code;
    const parsed = problemSchema.parse(plain);
    expect(parsed.type).toBe('https://buskplu.example/errors/store-not-found');
    expect(parsed.status).toBe(404);
  });

  it('keeps unknown extension members', () => {
    const parsed = problemSchema.parse({
      title: 'Conflict',
      status: 409,
      code: 'version_conflict',
    });
    expect(parsed.code).toBe('version_conflict');
  });
});

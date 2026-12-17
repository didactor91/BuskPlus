// Typed API wrapper tests (node environment), mirroring the T-106 client conventions.
import { describe, expect, it } from 'vitest';
import { createRefuelApi } from './refuel-api.js';
import { ApiError, ApiNetworkError } from '../../api/errors.js';

const INPUT = {
  id: '01234567-7abc-7def-8abc-abcdefabcdef',
  truckId: 'b3a1c2d4-0000-7000-8000-000000000001',
  refuelDate: '2026-12-16',
  km: 120000,
  liters: 45.5,
};

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function fetchRecorder(
  response: Response,
  networkError?: unknown,
): {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  calls: Array<{ url: string; init: RequestInit }>;
} {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (networkError !== undefined) throw networkError;
      return response;
    },
  };
}

describe('refuel-api', () => {
  it('POSTs the refuel to /api/v1/refuels with cookie + CSRF conventions', async () => {
    const created = { ...INPUT, driverId: 'd-1' };
    const recorder = fetchRecorder(jsonResponse(201, created));
    const api = createRefuelApi({ fetch: recorder.fetch, csrfToken: 'csrf-1' });
    await expect(api.createRefuel(INPUT)).resolves.toEqual(created);
    expect(recorder.calls[0]?.url).toBe('/api/v1/refuels');
    expect(recorder.calls[0]?.init.method).toBe('POST');
    expect(recorder.calls[0]?.init.credentials).toBe('include');
    const headers = recorder.calls[0]?.init.headers as Record<string, string>;
    expect(headers['X-CSRF-Token']).toBe('csrf-1');
    expect(headers['content-type']).toBe('application/json');
    expect(JSON.parse(String(recorder.calls[0]?.init.body))).toEqual(INPUT);
  });

  it('maps a problem+json response onto a typed ApiError with the stable code', async () => {
    const recorder = fetchRecorder(
      jsonResponse(400, {
        type: 'https://buskplu.example/errors/validation',
        title: 'Bad Request',
        status: 400,
        code: 'VALIDATION_ERROR',
        detail: 'liters: too small',
      }),
    );
    const api = createRefuelApi({ fetch: recorder.fetch, csrfToken: 'x' });
    const error = await api.createRefuel(INPUT).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.code).toBe('VALIDATION_ERROR');
    expect(apiError.status).toBe(400);
    expect(apiError.detail).toBe('liters: too small');
  });

  it('maps a non-problem error response onto UNKNOWN', async () => {
    const recorder = fetchRecorder(jsonResponse(502, 'upstream boom'));
    const api = createRefuelApi({ fetch: recorder.fetch, csrfToken: 'x' });
    await expect(api.createRefuel(INPUT)).rejects.toMatchObject({ code: 'UNKNOWN', status: 502 });
  });

  it('maps transport failures onto ApiNetworkError', async () => {
    const recorder = fetchRecorder(jsonResponse(200, {}), new TypeError('network down'));
    const api = createRefuelApi({ fetch: recorder.fetch, csrfToken: 'x' });
    const error = await api.createRefuel(INPUT).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiNetworkError);
    expect((error as ApiNetworkError).code).toBe('NETWORK_ERROR');
  });
});

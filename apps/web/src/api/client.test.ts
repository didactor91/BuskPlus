/**
 * T-106 · typed API client tests: session endpoints, ETag catalog reads,
 * trip mutations, sync batch, and RFC 9457 problem+json → typed errors
 * (TDD §8, §6). The network boundary is injected, so no server is needed.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  createPlanTemplateInput,
  closeTripInput,
  createTripInput,
  patchTripInput,
  syncMutationCreate,
} from './client.fixtures.js';
import { createApiClient, type FetchLike } from './client.js';
import type { SyncResponse } from './contracts.js';
import { ApiError, ApiNetworkError } from './errors.js';

interface RecordedCall {
  readonly url: string;
  readonly init: RequestInit;
}

const jsonResponse = (
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response =>
  new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...init.headers },
  });

const makeFetch = (
  handler: (url: string, init: RequestInit) => Response,
): { fetch: FetchLike; calls: RecordedCall[] } => {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = vi.fn(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      calls.push({ url, init });
      return handler(url, init);
    },
  );
  return { fetch: fetchImpl, calls };
};

const problem = (status: number, code: string, detail: string): Response =>
  new Response(
    JSON.stringify({
      type: 'about:blank',
      title: 'Conflict',
      status,
      code,
      detail,
      request_id: 'r-1',
    }),
    {
      status,
      headers: { 'content-type': 'application/problem+json' },
    },
  );

const headerOf = (init: RequestInit, name: string): string | null =>
  new Headers(init.headers).get(name);

/** Indexed access under `noUncheckedIndexedAccess`; throws when absent. */
const requireCall = (calls: RecordedCall[], index = 0): RecordedCall => {
  const call = calls[index];
  if (call === undefined) throw new Error(`expected a recorded call at index ${index}`);
  return call;
};

describe('createApiClient · session endpoints (TDD §8)', () => {
  it('login posts credentials with the CSRF header and parses the user', async () => {
    const user = { id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b', role: 'driver', name: 'Ana' };
    const { fetch, calls } = makeFetch(() => jsonResponse({ user }));
    const client = createApiClient({ fetch });

    const response = await client.login('ana@buskplu.cat', 'secret');

    expect(response).toEqual({ user });
    const call = requireCall(calls);
    expect(call.url).toBe('/api/v1/auth/login');
    expect(call.init.method).toBe('POST');
    expect(call.init.credentials).toBe('include');
    expect(headerOf(call.init, 'content-type')).toBe('application/json');
    expect(headerOf(call.init, 'x-csrf-token')).toBeTruthy();
    expect(JSON.parse(String(call.init.body))).toEqual({
      email: 'ana@buskplu.cat',
      password: 'secret',
    });
  });

  it('logout posts and resolves on 204 without a body', async () => {
    const { fetch, calls } = makeFetch(() => new Response(null, { status: 204 }));
    const client = createApiClient({ fetch });

    await expect(client.logout()).resolves.toBeUndefined();
    const call = requireCall(calls);
    expect(call.url).toBe('/api/v1/auth/logout');
    expect(call.init.method).toBe('POST');
    expect(call.init.credentials).toBe('include');
    expect(headerOf(call.init, 'x-csrf-token')).toBeTruthy();
  });

  it('me reads the session user with the email', async () => {
    const me = {
      id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
      role: 'driver',
      name: 'Ana',
      email: 'ana@buskplu.cat',
    };
    const { fetch, calls } = makeFetch(() => jsonResponse(me));
    const client = createApiClient({ fetch });

    await expect(client.me()).resolves.toEqual(me);
    const call = requireCall(calls);
    expect(call.url).toBe('/api/v1/me');
    expect(call.init.method).toBe('GET');
    expect(call.init.credentials).toBe('include');
    // GET is a simple request: no CSRF header (TDD §9 mutating methods only).
    expect(headerOf(call.init, 'x-csrf-token')).toBeNull();
  });
});

describe('createApiClient · problem+json → typed errors (TDD §6)', () => {
  it('maps a problem document onto ApiError with the stable code and status', async () => {
    const { fetch } = makeFetch(() =>
      problem(409, 'TRIP_EXISTS', 'A different trip already uses this id'),
    );
    const client = createApiClient({ fetch });

    const error = await client.createTrip(createTripInput()).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: 'TRIP_EXISTS',
      status: 409,
      detail: 'A different trip already uses this id',
    });
  });

  it('falls back to a UNKNOWN typed error when the body is not problem+json', async () => {
    const { fetch } = makeFetch(
      () =>
        new Response('<html>oops</html>', {
          status: 502,
          headers: { 'content-type': 'text/html' },
        }),
    );
    const client = createApiClient({ fetch });

    await expect(client.me()).rejects.toMatchObject({ code: 'UNKNOWN', status: 502 });
  });

  it('wraps a network failure into ApiNetworkError with the NETWORK_ERROR code', async () => {
    const { fetch } = makeFetch(() => {
      throw new TypeError('network down');
    });
    const client = createApiClient({ fetch });

    await expect(client.me()).rejects.toBeInstanceOf(ApiNetworkError);
    await expect(client.me()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});

describe('createApiClient · catalog reads with ETag (TDD §8, T-103)', () => {
  it('listStores returns data and the ETag, and answers 304 as not modified', async () => {
    const stores = [
      { id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b', shopCode: '9', name: 'PlusFresc Balaguer' },
    ];
    let calls = 0;
    const { fetch } = makeFetch((_url, init) => {
      calls += 1;
      if (headerOf(init, 'if-none-match') === '"etag-1"') {
        return new Response(null, { status: 304, headers: { etag: '"etag-1"' } });
      }
      return jsonResponse(stores, { headers: { etag: '"etag-1"' } });
    });
    const client = createApiClient({ fetch });

    const first = await client.listStores();
    expect(first).toEqual({ data: stores, etag: '"etag-1"' });
    expect(calls).toBe(1);

    const second = await client.listStores({ ifNoneMatch: '"etag-1"' });
    expect(second).toEqual({ data: null, etag: '"etag-1"' });
    expect(calls).toBe(2);
  });

  it('getFacility reads one facility by id', async () => {
    const facility = { id: 'supsa', name: 'SUPSA', entry: 5, docks: { A: 10 } };
    const { fetch, calls } = makeFetch(() =>
      jsonResponse(facility, { headers: { etag: '"f-1"' } }),
    );
    const client = createApiClient({ fetch });

    await expect(client.getFacility('supsa')).resolves.toEqual({ data: facility, etag: '"f-1"' });
    expect(calls[0]?.url).toBe('/api/v1/facilities/supsa');
  });
});

describe('createApiClient · plan templates (TDD §8)', () => {
  it('lists templates', async () => {
    const templates = [
      {
        id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
        clientId: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7c',
        name: 'Setmana 1',
        trips: [],
      },
    ];
    const { fetch, calls } = makeFetch(() => jsonResponse(templates));
    const client = createApiClient({ fetch });

    await expect(client.listPlanTemplates()).resolves.toEqual(templates);
    expect(calls[0]?.url).toBe('/api/v1/plan-templates');
    expect(calls[0]?.init.method).toBe('GET');
  });

  it('creates and patches templates with the CSRF header', async () => {
    const template = { id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7d', name: 'Setmana 1', trips: [] };
    const { fetch, calls } = makeFetch(() => jsonResponse(template));
    const client = createApiClient({ fetch });

    await expect(client.createPlanTemplate(createPlanTemplateInput())).resolves.toEqual(template);
    const created = requireCall(calls);
    expect(created.url).toBe('/api/v1/plan-templates');
    expect(created.init.method).toBe('POST');
    expect(headerOf(created.init, 'x-csrf-token')).toBeTruthy();

    await expect(client.patchPlanTemplate(template.id, { name: 'Setmana 2' })).resolves.toEqual(
      template,
    );
    const patched = requireCall(calls, 1);
    expect(patched.url).toBe(`/api/v1/plan-templates/${template.id}`);
    expect(patched.init.method).toBe('PATCH');
  });
});

describe('createApiClient · trips (TDD §8, ADR-007)', () => {
  it('createTrip posts the payload and returns the stored trip', async () => {
    const trip = {
      id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
      status: 'open',
      version: 1,
      stops: [],
    };
    const { fetch, calls } = makeFetch(() => jsonResponse(trip, { status: 201 }));
    const client = createApiClient({ fetch });

    await expect(client.createTrip(createTripInput())).resolves.toEqual(trip);
    const call = requireCall(calls);
    expect(call.url).toBe('/api/v1/trips');
    expect(call.init.method).toBe('POST');
    expect(JSON.parse(String(call.init.body))).toEqual(createTripInput());
  });

  it('updateTrip patches with the version for the optimistic check', async () => {
    const trip = { id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b', version: 2, stops: [] };
    const { fetch, calls } = makeFetch(() => jsonResponse(trip));
    const client = createApiClient({ fetch });
    const tripId = '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b';

    await expect(client.updateTrip(tripId, patchTripInput())).resolves.toEqual(trip);
    const call = requireCall(calls);
    expect(call.url).toBe(`/api/v1/trips/${tripId}`);
    expect(call.init.method).toBe('PATCH');
    expect(JSON.parse(String(call.init.body))).toEqual(patchTripInput());
  });

  it('closeTrip posts the final km', async () => {
    const trip = {
      id: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
      status: 'closed',
      kmEnd: 320,
      stops: [],
    };
    const { fetch, calls } = makeFetch(() => jsonResponse(trip));
    const client = createApiClient({ fetch });
    const tripId = '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b';

    await expect(client.closeTrip(tripId, closeTripInput())).resolves.toEqual(trip);
    const call = requireCall(calls);
    expect(call.url).toBe(`/api/v1/trips/${tripId}/close`);
    expect(call.init.method).toBe('POST');
    expect(JSON.parse(String(call.init.body))).toEqual(closeTripInput());
  });

  it('listTrips builds the from/to/driver query', async () => {
    const { fetch, calls } = makeFetch(() => jsonResponse([]));
    const client = createApiClient({ fetch });

    await client.listTrips({
      from: '2026-01-01',
      to: '2026-01-31',
      driver: '0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
    });
    expect(calls[0]?.url).toBe(
      '/api/v1/trips?from=2026-01-01&to=2026-01-31&driver=0195c8e2-7f6a-7c0e-9a1b-2c3d4e5f6a7b',
    );

    await client.listTrips();
    expect(calls[1]?.url).toBe('/api/v1/trips');
  });
});

describe('createApiClient · POST /sync (TDD §8, §5.3)', () => {
  it('posts the batch and returns validated per-op results', async () => {
    const response: SyncResponse = {
      results: [{ id: 'm-1', tripId: 't-1', type: 'trip.create', status: 'applied', version: 1 }],
    };
    const { fetch, calls } = makeFetch(() => jsonResponse(response));
    const client = createApiClient({ fetch });

    const request = { mutations: [syncMutationCreate()] };
    await expect(client.sync(request)).resolves.toEqual(response);
    const call = requireCall(calls);
    expect(call.url).toBe('/api/v1/sync');
    expect(call.init.method).toBe('POST');
    expect(headerOf(call.init, 'x-csrf-token')).toBeTruthy();
    expect(JSON.parse(String(call.init.body))).toEqual(request);
  });

  it('rejects a malformed sync response with INVALID_RESPONSE', async () => {
    const { fetch } = makeFetch(() => jsonResponse({ results: 'nope' }));
    const client = createApiClient({ fetch });

    await expect(client.sync({ mutations: [syncMutationCreate()] })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 200,
    });
  });
});

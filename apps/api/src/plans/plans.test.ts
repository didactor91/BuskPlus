/**
 * T-105 · plan template routes (TDD §8: `GET/POST/PATCH /plan-templates` for
 * admin+employee, client scoping; §7 `plan_templates` + `plan_trips` +
 * `plan_stops`) — against a real PostgreSQL container (TDD §10), reusing the
 * auth test harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

import {
  first,
  loginCookie,
  makeAuthApp,
  seedUser,
  startAuthHarness,
  stopAuthHarness,
  type AuthHarness,
  type InjectResult,
} from '../auth/testing';

import { linkUserClient, seedClient, seedStore, seedTruck } from '../trips/test-helpers';

let h: AuthHarness;
let app: FastifyInstance;

let clientA: string;
let clientB: string;
let truckA: string;
let storeA1: string;
let storeA2: string;
let storeB1: string;

let employeeACookie: string;
let employeeBCookie: string;
let adminCookie: string;
let driverCookie: string;

beforeAll(async () => {
  h = await startAuthHarness();
  app = makeAuthApp(h);

  clientA = await seedClient(h.sql, 'Plan Client A');
  clientB = await seedClient(h.sql, 'Plan Client B');
  truckA = await seedTruck(h.sql, 'PLAN-01', 'Plan truck');
  storeA1 = await seedStore(h.sql, clientA, { shopCode: '11', name: 'Plan Store 1' });
  storeA2 = await seedStore(h.sql, clientA, { shopCode: '22', name: 'Plan Store 2' });
  storeB1 = await seedStore(h.sql, clientB, { shopCode: '33', name: 'Plan Store B' });

  const employeeA = await seedUser(h.sql, h.config, {
    email: 'plan-a@example.com',
    password: 'pw-a',
    role: 'employee',
    name: 'Plan A',
  });
  await linkUserClient(h.sql, employeeA, clientA);
  const employeeB = await seedUser(h.sql, h.config, {
    email: 'plan-b@example.com',
    password: 'pw-b',
    role: 'employee',
    name: 'Plan B',
  });
  await linkUserClient(h.sql, employeeB, clientB);
  await seedUser(h.sql, h.config, {
    email: 'plan-admin@example.com',
    password: 'pw-admin',
    role: 'admin',
    name: 'Plan Admin',
  });
  await seedUser(h.sql, h.config, {
    email: 'plan-driver@example.com',
    password: 'pw-driver',
    role: 'driver',
    name: 'Plan Driver',
  });

  employeeACookie = await loginCookie(app, 'plan-a@example.com', 'pw-a');
  employeeBCookie = await loginCookie(app, 'plan-b@example.com', 'pw-b');
  adminCookie = await loginCookie(app, 'plan-admin@example.com', 'pw-admin');
  driverCookie = await loginCookie(app, 'plan-driver@example.com', 'pw-driver');
}, 120_000);

afterAll(async () => {
  await stopAuthHarness(h);
});

// --- payload factories ---------------------------------------------------------

interface PlanStopPayload {
  readonly storeId: string;
  readonly types: readonly string[];
}

interface PlanTripPayload {
  readonly weekday: number;
  readonly shift: string;
  readonly kind?: string;
  readonly loadLabel?: string | null;
  readonly stops: readonly PlanStopPayload[];
}

interface PlanTemplatePayload {
  readonly clientId: string;
  readonly truckId?: string | null;
  readonly name: string;
  readonly routeNo?: number | null;
  readonly trips?: readonly PlanTripPayload[];
}

function makeTemplatePayload(overrides: Partial<PlanTemplatePayload> = {}): PlanTemplatePayload {
  return {
    clientId: clientA,
    name: 'Ruta Girona',
    truckId: truckA,
    routeNo: 12,
    trips: [
      {
        weekday: 1,
        shift: 'M',
        loadLabel: 'Ruta matí',
        stops: [{ storeId: storeA1, types: ['S', 'V'] }],
      },
      {
        weekday: 1,
        shift: 'T',
        loadLabel: 'Ruta tarda',
        stops: [
          { storeId: storeA2, types: ['C'] },
          { storeId: storeA1, types: [] },
        ],
      },
    ],
    ...overrides,
  };
}

function post(cookie: string, payload: object): Promise<InjectResult> {
  return app.inject({
    method: 'POST',
    url: '/api/v1/plan-templates',
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload,
  });
}

function patch(cookie: string, id: string, payload: object): Promise<InjectResult> {
  return app.inject({
    method: 'PATCH',
    url: `/api/v1/plan-templates/${id}`,
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'test-csrf', cookie },
    payload,
  });
}

function list(cookie: string): Promise<InjectResult> {
  return app.inject({ method: 'GET', url: '/api/v1/plan-templates', headers: { cookie } });
}

function expectObject(response: InjectResult): Record<string, unknown> {
  const body: unknown = response.json();
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error(`expected a JSON object, got: ${response.body.slice(0, 300)}`);
  }
  return body as Record<string, unknown>;
}

function expectArray(response: InjectResult): readonly Record<string, unknown>[] {
  const body: unknown = response.json();
  if (!Array.isArray(body)) {
    throw new Error(`expected a JSON array, got: ${response.body.slice(0, 300)}`);
  }
  return body;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

describe('GET /api/v1/plan-templates (TDD §8)', () => {
  it('requires a session and the admin/employee roles', async () => {
    const anonymous = await list('');
    expect(anonymous.statusCode).toBe(401);

    const driver = await list(driverCookie);
    expect(driver.statusCode).toBe(403);
    expect(driver.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('scopes an employee to the templates of their own clients', async () => {
    const createdA = await post(employeeACookie, makeTemplatePayload({ name: 'A template' }));
    expect(createdA.statusCode).toBe(201);
    const createdB = await post(
      employeeBCookie,
      makeTemplatePayload({ clientId: clientB, name: 'B template', trips: [] }),
    );
    expect(createdB.statusCode).toBe(201);

    const mine = expectArray(await list(employeeACookie));
    expect(mine.map((row) => row['name'])).toEqual(['A template']);
    expect(JSON.stringify(mine)).not.toContain('B template');

    const admins = expectArray(await list(adminCookie));
    expect(new Set(admins.map((row) => row['name']))).toEqual(
      new Set(['A template', 'B template']),
    );
  });

  it('returns the full contract shape with nested trips and stops', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Shape' })),
    );
    const templateId = created['id'] as string;

    const mine = expectArray(await list(employeeACookie));
    const template = mine.find((row) => row['id'] === templateId);
    expect(template).toBeDefined();

    const keys = Object.keys(template ?? {}).sort();
    expect(keys).toEqual(['clientId', 'id', 'name', 'routeNo', 'trips', 'truckId']);

    const trips = (template ?? {})['trips'] as readonly Record<string, unknown>[];
    expect(trips).toHaveLength(2);
    expect(trips[0]).toMatchObject({
      weekday: 1,
      shift: 'M',
      position: 0,
      kind: 'ruta',
      loadLabel: 'Ruta matí',
    });
    expect(trips[1]).toMatchObject({ weekday: 1, shift: 'T', position: 0 });

    const stops = (trips[1] ?? {})['stops'] as readonly Record<string, unknown>[];
    expect(stops).toHaveLength(2);
    expect(stops[0]).toMatchObject({ position: 0, storeId: storeA2, types: ['C'] });
    expect(stops[1]).toMatchObject({ position: 1, storeId: storeA1, types: [] });
    for (const stop of stops) {
      expect(UUID_RE.test(String(stop['id']))).toBe(true);
    }
  });
});

describe('POST /api/v1/plan-templates (TDD §8)', () => {
  it('creates a template for an allowed client and audits it', async () => {
    const response = await post(
      employeeACookie,
      makeTemplatePayload({ name: 'Audit me', routeNo: 7, truckId: null }),
    );

    expect(response.statusCode).toBe(201);
    const body = expectObject(response);
    expect(body).toMatchObject({ clientId: clientA, name: 'Audit me', routeNo: 7, truckId: null });
    expect(UUID_RE.test(String(body['id']))).toBe(true);

    const audits = await h.sql<
      { action: string; entity: string }[]
    >`SELECT action, entity FROM audit_log WHERE entity = 'plan_template' AND entity_id = ${String(body['id'])}`;
    expect(audits.map((row) => row.action)).toEqual(['plan_template.created']);
  });

  it('derives trip positions per weekday+shift from the array order', async () => {
    const response = await post(
      employeeACookie,
      makeTemplatePayload({
        name: 'Positions',
        trips: [
          { weekday: 2, shift: 'M', loadLabel: null, stops: [] },
          { weekday: 2, shift: 'M', loadLabel: null, stops: [] },
          { weekday: 2, shift: 'T', loadLabel: null, stops: [] },
        ],
      }),
    );

    expect(response.statusCode).toBe(201);
    const trips = expectObject(response)['trips'] as readonly Record<string, unknown>[];
    expect(trips.map((trip) => trip['position'])).toEqual([0, 1, 0]);
  });

  it('denies an employee creating for a foreign client', async () => {
    const response = await post(employeeACookie, makeTemplatePayload({ clientId: clientB }));
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('validates the payload: name, weekday range, unknown truck, foreign store', async () => {
    const badWeekday = await post(
      employeeACookie,
      makeTemplatePayload({
        name: 'Bad weekday',
        trips: [{ weekday: 7, shift: 'M', stops: [] }],
      }),
    );
    expect(badWeekday.statusCode).toBe(400);
    expect(badWeekday.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const unknownTruck = await post(
      employeeACookie,
      makeTemplatePayload({ name: 'Bad truck', truckId: crypto.randomUUID() }),
    );
    expect(unknownTruck.statusCode).toBe(400);

    const foreignStop = await post(
      employeeACookie,
      makeTemplatePayload({
        name: 'Foreign stop',
        trips: [{ weekday: 1, shift: 'M', stops: [{ storeId: storeB1, types: [] }] }],
      }),
    );
    expect(foreignStop.statusCode).toBe(400);
    expect(foreignStop.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const emptyName = await post(employeeACookie, makeTemplatePayload({ name: '' }));
    expect(emptyName.statusCode).toBe(400);
  });
});

describe('PATCH /api/v1/plan-templates/:id (TDD §8)', () => {
  it('404 for unknown and malformed ids', async () => {
    const unknown = await patch(adminCookie, crypto.randomUUID(), { name: 'x' });
    expect(unknown.statusCode).toBe(404);

    const malformed = await patch(adminCookie, 'not-a-uuid', { name: 'x' });
    expect(malformed.statusCode).toBe(404);
  });

  it('answers 404 to an employee for a template of another client (no leak)', async () => {
    const created = expectObject(
      await post(adminCookie, makeTemplatePayload({ clientId: clientB, name: 'Secret B' })),
    );
    const templateId = created['id'] as string;

    const denied = await patch(employeeACookie, templateId, { name: 'hacked' });
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).toMatchObject({ code: 'NOT_FOUND' });

    const listed = expectArray(await list(employeeACookie));
    expect(JSON.stringify(listed)).not.toContain('Secret B');
  });

  it('updates top-level fields and audits the change', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Before' })),
    );
    const templateId = created['id'] as string;

    const response = await patch(employeeACookie, templateId, {
      name: 'After',
      routeNo: 42,
      truckId: null,
    });

    expect(response.statusCode).toBe(200);
    expect(expectObject(response)).toMatchObject({
      id: templateId,
      name: 'After',
      routeNo: 42,
      truckId: null,
    });

    const audits = await h.sql<
      { action: string }[]
    >`SELECT action FROM audit_log WHERE entity = 'plan_template' AND entity_id = ${templateId}`;
    expect(audits.map((row) => row.action)).toEqual([
      'plan_template.created',
      'plan_template.updated',
    ]);
  });

  it('replaces the whole trip list when trips are provided', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Replace' })),
    );
    const templateId = created['id'] as string;

    const response = await patch(employeeACookie, templateId, {
      trips: [
        {
          weekday: 5,
          shift: 'M',
          kind: 'neveras',
          loadLabel: 'Neveras viernes',
          stops: [{ storeId: storeA1, types: ['P'] }],
        },
      ],
    });

    expect(response.statusCode).toBe(200);
    const trips = expectObject(response)['trips'] as readonly Record<string, unknown>[];
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({
      weekday: 5,
      shift: 'M',
      position: 0,
      kind: 'neveras',
      loadLabel: 'Neveras viernes',
    });

    const rows = await h.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM plan_trips WHERE template_id = ${templateId}`;
    expect(first(rows).n).toBe(1);
  });

  it('rejects an empty patch and a foreign store in the replacement trips', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Empty patch' })),
    );
    const templateId = created['id'] as string;

    const empty = await patch(employeeACookie, templateId, {});
    expect(empty.statusCode).toBe(400);

    const foreign = await patch(employeeACookie, templateId, {
      trips: [{ weekday: 3, shift: 'T', stops: [{ storeId: storeB1, types: [] }] }],
    });
    expect(foreign.statusCode).toBe(400);
    expect(foreign.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('assigns a real truck, validates an unknown one and clears the trip list', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Truck patch', truckId: null })),
    );
    const templateId = created['id'] as string;

    const assigned = await patch(employeeACookie, templateId, { truckId: truckA });
    expect(assigned.statusCode).toBe(200);
    expect(expectObject(assigned)).toMatchObject({ truckId: truckA });

    const emptied = await patch(employeeACookie, templateId, { trips: [] });
    expect(emptied.statusCode).toBe(200);
    expect(expectObject(emptied)['trips']).toEqual([]);

    const mine = expectArray(await list(employeeACookie));
    const template = mine.find((row) => row['id'] === templateId);
    expect(template).toBeDefined();
    expect((template ?? {})['trips']).toEqual([]);
  });

  it('rejects an unknown truck on a top-level patch without trips (400, not 500)', async () => {
    const created = expectObject(
      await post(employeeACookie, makeTemplatePayload({ name: 'Bad truck patch', truckId: null })),
    );
    const templateId = created['id'] as string;

    const response = await patch(employeeACookie, templateId, { truckId: crypto.randomUUID() });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    const mine = expectArray(await list(employeeACookie));
    const template = mine.find((row) => row['id'] === templateId);
    expect((template ?? {})['truckId']).toBeNull();
  });
});

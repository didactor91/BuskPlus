import { describe, expect, it } from 'vitest';
import {
  backupFileName,
  buildBackupPayload,
  buildItemPayload,
  parseBackupPayload,
  parseItemPayload,
} from './backup.js';
import type { RouteState, RouteTrip } from '../route/route-model.js';
import { emptyPlanWeek, type PlanWeek } from '../plan/plan-model.js';
import type { SavedItem } from './library-model.js';

const trip = (over: Partial<RouteTrip> = {}): RouteTrip => ({
  id: 't1',
  label: 'Viaje 1',
  kind: 'ruta',
  kmStart: 100,
  kmEnd: 150,
  stops: [{ storeId: '02', types: ['S', 'V'], carts: 2, done: true }],
  ...over,
});

const planWeek = (): PlanWeek => ({
  name: 'Ruta 9',
  day: 2,
  shift: 'M',
  entries: {
    '2M': [
      {
        name: 'Martes',
        load: 'T',
        note: '',
        kind: 'ruta',
        stops: [{ storeId: '28', types: ['C'] }],
      },
    ],
  },
});

const route = (
  trips: readonly RouteTrip[] = [trip()],
  activeId: string | null = 't1',
): RouteState => ({
  trips,
  activeId,
});

const item = (over: Partial<SavedItem> = {}): SavedItem => ({
  id: 'l1',
  kind: 'route',
  name: 'Mi Ruta',
  at: 1_700_000_000_000,
  data: { trips: [trip()] },
  ...over,
});

describe('backup file name (TDD §12, v11 parity)', () => {
  it('is buskplu-copia-AAAA-MM-DD.json with the local date', () => {
    expect(backupFileName(new Date(2026, 0, 9))).toBe('buskplu-copia-2026-01-09.json');
    expect(backupFileName(new Date(2026, 11, 31))).toBe('buskplu-copia-2026-12-31.json');
  });
});

describe('buildBackupPayload', () => {
  it('produces the v11 backup envelope: app buskplu, v 1, kind backup', () => {
    const payload = buildBackupPayload({
      route: route(),
      plan: planWeek(),
      library: { items: [item()] },
      at: 42,
    });
    expect(payload).toMatchObject({
      app: 'buskplu',
      v: 1,
      kind: 'backup',
      at: 42,
    });
    expect(payload.state.active).toBe('t1');
    expect(Array.isArray(payload.state.trips)).toBe(true);
    expect(Array.isArray(payload.lib)).toBe(true);
  });

  it('exports trips in the v11 shape (name, stops with id/carros)', () => {
    const payload = buildBackupPayload({
      route: route(),
      plan: emptyPlanWeek(),
      library: { items: [] },
      at: 0,
    });
    expect(payload.state.trips[0]).toEqual({
      id: 't1',
      name: 'Viaje 1',
      load: '',
      note: '',
      kind: 'ruta',
      done: true,
      end: 0,
      kmStart: 100,
      kmEnd: 150,
      stops: [{ id: '02', types: ['S', 'V'], carros: 2, nevera: false, done: true }],
    });
    expect(payload.state.plan).toEqual({
      name: '',
      day: 1,
      shift: 'T',
      t: {},
    });
  });

  it('exports library items with v11 data shapes', () => {
    const payload = buildBackupPayload({
      route: route(),
      plan: planWeek(),
      library: {
        items: [
          item(),
          item({
            id: 'l2',
            kind: 'plan',
            name: 'Plan semanal',
            data: { name: 'Ruta 9', entries: planWeek().entries },
          }),
        ],
      },
      at: 0,
    });
    expect(payload.lib[0]).toEqual({
      id: 'l1',
      kind: 'route',
      name: 'Mi Ruta',
      at: 1_700_000_000_000,
      data: { trips: payload.state.trips },
    });
    expect(payload.lib[1]?.data).toMatchObject({ name: 'Ruta 9' });
    const planData = payload.lib[1]?.data as { t?: Record<string, unknown[]> };
    expect(planData.t?.['2M']?.[0]).toMatchObject({
      name: 'Martes',
      stops: [{ id: '28', types: ['C'] }],
    });
  });
});

describe('parseBackupPayload', () => {
  it('round-trips a backup built by this app', () => {
    const payload = buildBackupPayload({
      route: route(),
      plan: planWeek(),
      library: {
        items: [
          item(),
          item({
            id: 'l2',
            kind: 'plan',
            name: 'Plan',
            data: { name: 'R', entries: planWeek().entries },
          }),
        ],
      },
      at: 7,
    });
    const parsed = parseBackupPayload(JSON.stringify(payload));
    expect(parsed).not.toBeNull();
    expect(parsed?.route).toEqual(route());
    expect(parsed?.plan).toEqual(planWeek());
    expect(parsed?.library.items).toHaveLength(2);
    expect(parsed?.library.items[0]).toEqual(item());
  });

  it('imports a real v11 backup (trips with name/load, plan t, lib)', () => {
    const v11 = {
      app: 'buskplu',
      v: 1,
      kind: 'backup',
      at: 1_700_000_000_000,
      state: {
        trips: [
          {
            id: 't5',
            name: 'Viaje 1',
            load: 'T',
            note: 'salida 7:00',
            kind: 'ruta',
            done: true,
            end: 0,
            kmStart: 100,
            kmEnd: 180,
            stops: [
              { id: '02', types: ['S', 'V'], carros: 3, nevera: true },
              { id: '28', types: ['C'], carros: 1, nevera: false },
            ],
          },
        ],
        active: 't5',
        plan: {
          name: 'Ruta 9',
          day: 2,
          shift: 'M',
          t: {
            '2M': [
              {
                name: 'Martes M',
                load: 'T',
                note: '',
                kind: 'ruta',
                stops: [{ id: '28', types: ['C'] }],
              },
            ],
          },
        },
      },
      lib: [
        {
          id: 'lABC',
          kind: 'route',
          name: 'Ruta guardada',
          at: 1_700_000_000_000,
          data: {
            trips: [
              {
                id: 't9',
                name: 'Viaje',
                load: '',
                note: '',
                kind: 'carros',
                stops: [{ id: 'B5', types: ['P'] }],
              },
            ],
          },
        },
        {
          id: 'lDEF',
          kind: 'plan',
          name: 'Plan guardado',
          at: 1_700_000_100_000,
          data: {
            name: 'Plan 9',
            t: {
              '1T': [
                {
                  name: 'Lun T',
                  load: '',
                  note: '',
                  kind: 'ruta',
                  stops: [{ id: '02', types: ['S'] }],
                },
              ],
            },
          },
        },
      ],
    };
    const parsed = parseBackupPayload(JSON.stringify(v11));
    expect(parsed).not.toBeNull();
    expect(parsed?.route.trips[0]).toEqual({
      id: 't5',
      label: 'Viaje 1',
      kind: 'ruta',
      kmStart: 100,
      kmEnd: 180,
      stops: [
        { storeId: '02', types: ['S', 'V'], carts: 3, done: false },
        { storeId: '28', types: ['C'], carts: 1, done: false },
      ],
    });
    expect(parsed?.route.activeId).toBe('t5');
    expect(parsed?.plan.name).toBe('Ruta 9');
    expect(parsed?.plan.day).toBe(2);
    expect(parsed?.plan.entries['2M']?.[0]?.stops[0]?.storeId).toBe('28');
    expect(parsed?.library.items[0]).toMatchObject({
      id: 'lABC',
      kind: 'route',
      name: 'Ruta guardada',
    });
    expect(parsed?.library.items[0]?.data).toEqual({
      trips: [
        {
          id: 't9',
          label: 'Viaje',
          kind: 'carros',
          kmStart: null,
          kmEnd: null,
          stops: [{ storeId: 'B5', types: ['P'], carts: 0, done: false }],
        },
      ],
    });
    expect(parsed?.library.items[1]?.data).toMatchObject({ name: 'Plan 9' });
  });

  it('rejects files that are not buskplu backups', () => {
    expect(parseBackupPayload('')).toBeNull();
    expect(parseBackupPayload('no json')).toBeNull();
    expect(parseBackupPayload('{"app":"otro"}')).toBeNull();
    expect(parseBackupPayload('{"app":"buskplu","v":2,"kind":"backup"}')).toBeNull();
    expect(parseBackupPayload('{"app":"buskplu","v":1,"kind":"route"}')).toBeNull();
    expect(
      parseBackupPayload('{"app":"buskplu","v":1,"kind":"backup","state":{"trips":42}}'),
    ).toBeNull();
  });

  it('drops active ids that do not match any trip', () => {
    const payload = buildBackupPayload({
      route: route(),
      plan: emptyPlanWeek(),
      library: { items: [] },
      at: 0,
    });
    const mutated = { ...payload, state: { ...payload.state, active: 'desconocido' } };
    const parsed = parseBackupPayload(JSON.stringify(mutated));
    expect(parsed?.route.activeId).toBeNull();
  });
});

describe('item payloads (single guardada export/import)', () => {
  it('exports one item with the v11 envelope', () => {
    const payload = buildItemPayload(item(), 5);
    expect(payload).toMatchObject({ app: 'buskplu', v: 1, kind: 'route', name: 'Mi Ruta', at: 5 });
    const parsed = parseItemPayload(JSON.stringify(payload));
    expect(parsed?.item).toEqual({ ...item(), at: 5 });
  });

  it('imports a v11 single-item file', () => {
    const v11 = {
      app: 'buskplu',
      v: 1,
      kind: 'plan',
      name: 'Plan viejo',
      at: 1,
      data: {
        name: 'Plan 9',
        t: { '6T': [{ name: 'Sáb', load: '', note: '', kind: 'ruta', stops: [] }] },
      },
    };
    const parsed = parseItemPayload(JSON.stringify(v11));
    expect(parsed?.item).toMatchObject({ kind: 'plan', name: 'Plan viejo' });
  });

  it('rejects non-item files', () => {
    expect(parseItemPayload('{}')).toBeNull();
    expect(parseItemPayload('{"app":"buskplu","v":1,"kind":"backup"}')).toBeNull();
  });
});

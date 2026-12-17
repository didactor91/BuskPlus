import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createPlanStore } from './plan-store.js';
import { entryFromTrip as entryFromTripPublic } from './plan-model.js';
import { indexedDbPlanAdapter } from './plan-adapter.js';
import {
  emptyPlanWeek,
  planKey,
  parsePlanWeek,
  type PlanEntry,
  type PlanWeek,
} from './plan-model.js';
import type { RouteTrip } from '../route/route-model.js';

const trip = (over: Partial<RouteTrip> = {}): RouteTrip => ({
  id: 't1',
  label: 'Viaje 1',
  kind: 'ruta',
  kmStart: 100,
  kmEnd: null,
  stops: [{ storeId: '02', types: ['S', 'V'], carts: 2, done: false }],
  ...over,
});

const entry = (name: string, over: Partial<PlanEntry> = {}): PlanEntry => ({
  name,
  load: '',
  note: '',
  kind: 'ruta',
  stops: [{ storeId: '02', types: ['S'] }],
  ...over,
});

describe('plan model', () => {
  it('starts empty: Monday, afternoon shift, no entries', () => {
    const week = emptyPlanWeek();
    expect(week).toEqual({ name: '', day: 1, shift: 'T', entries: {} });
    expect(planKey(week.day, week.shift)).toBe('1T');
  });

  it('accepts a v11-shaped plan week (stops keyed by `id`) and normalizes it', () => {
    const parsed = parsePlanWeek({
      name: 'Ruta 9',
      day: 3,
      shift: 'M',
      t: {
        '3M': [
          {
            name: 'Carga',
            load: 'T',
            note: '',
            kind: 'ruta',
            stops: [{ id: '02', types: ['S', 'X'] }],
          },
        ],
      },
    });
    expect(parsed).toEqual({
      name: 'Ruta 9',
      day: 3,
      shift: 'M',
      entries: {
        '3M': [
          {
            name: 'Carga',
            load: 'T',
            note: '',
            kind: 'ruta',
            stops: [{ storeId: '02', types: ['S'] }],
          },
        ],
      },
    });
  });

  it('rejects invalid days, shifts, keys and non-object values', () => {
    expect(parsePlanWeek(null)).toBeNull();
    expect(parsePlanWeek('no')).toBeNull();
    const fixedDay = parsePlanWeek({ day: 9, shift: 'T', entries: {} });
    expect(fixedDay?.day).toBe(1);
    const fixedShift = parsePlanWeek({ day: 2, shift: 'N', entries: {} });
    expect(fixedShift?.shift).toBe('T');
    const dropped = parsePlanWeek({ day: 2, shift: 'M', entries: { '2M': [], '9X': [{}] } });
    expect(dropped?.entries).toEqual({ '2M': [] });
  });

  it('converts a route trip into a template entry copying stops and kind', () => {
    const source = trip({
      label: 'Ruta neveras',
      kind: 'neveras',
      stops: [{ storeId: '28', types: ['C'], carts: 5, done: true }],
    });
    expect(entryFromTripPublic(source)).toEqual({
      name: 'Ruta neveras',
      load: '',
      note: '',
      kind: 'neveras',
      stops: [{ storeId: '28', types: ['C'] }],
    });
  });
});

describe('plan store', () => {
  it('addTemplate stores an entry under the given day/shift and selects them', () => {
    const store = createPlanStore();
    store.addTemplate(trip({ label: 'Martes M' }), 2, 'M');
    const week = store.get();
    expect(week.day).toBe(2);
    expect(week.shift).toBe('M');
    expect(week.entries['2M']).toEqual([
      entry('Martes M', { stops: [{ storeId: '02', types: ['S', 'V'] }] }),
    ]);
  });

  it('keeps insertion order for several templates of the same slot (positions)', () => {
    const store = createPlanStore();
    store.addTemplate(trip({ id: 'a', label: 'A' }), 1, 'T');
    store.addTemplate(trip({ id: 'b', label: 'B' }), 1, 'T');
    const slot = store.get().entries['1T'] ?? [];
    expect(slot.map((item) => item.name)).toEqual(['A', 'B']);
  });

  it('does not share stop arrays between store and trip source', () => {
    const source = trip();
    const store = createPlanStore();
    store.addTemplate(source, 4, 'M');
    const slot = store.get().entries['4M'] ?? [];
    // The entry copies the stop types instead of sharing the source array.
    expect(slot[0]?.stops[0]?.types).not.toBe(source.stops[0]?.types);
    expect(slot[0]?.stops[0]?.types).toEqual(['S', 'V']);
  });

  it('clearAll resets the whole weekly template', () => {
    const store = createPlanStore();
    store.addTemplate(trip(), 5, 'M');
    store.clearAll();
    expect(store.get()).toEqual(emptyPlanWeek());
  });

  it('persists through the IndexedDB plans adapter and hydrates back', async () => {
    const first = createPlanStore(indexedDbPlanAdapter());
    first.addTemplate(trip({ label: 'Persistido' }), 6, 'T');
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = createPlanStore(indexedDbPlanAdapter());
    await second.hydrate();
    const slot = second.get().entries['6T'] ?? [];
    expect(slot.map((item) => item.name)).toEqual(['Persistido']);
    await second.clearAll();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await indexedDbPlanAdapter().load()) ?? ({} as PlanWeek)).toEqual(emptyPlanWeek());
  });
});

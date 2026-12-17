/**
 * Load model tests (T-024): pure mapping helpers between the Mi Ruta trip and
 * the domain load planner, the reference facility of 03-DOMAIN-PLANNER-SPEC
 * §2, and the Spanish texts shared by the Carga components.
 */
import { describe, expect, it } from 'vitest';
import { planLoad, type Cart, type DockCode, type Facility } from '@buskplu/domain';
import type { RouteStop, RouteTrip } from '../route/route-model.js';
import {
  DEFAULT_FACILITY,
  defaultLoadOptions,
  describeColumns,
  describeFacilityMap,
  describeOrder,
  distributeCarts,
  internalTripCard,
  orderSteps,
  parseColumns,
  parseFacility,
  parseOrder,
  planTrip,
  storeLabel,
  storeName,
  stopToPlanStop,
  tripToPlanInput,
} from './load-model.js';

const stop = (storeId: string, types: RouteStop['types'], carts: number): RouteStop => ({
  storeId,
  types,
  carts,
  done: false,
});

const trip = (stops: readonly RouteStop[]): RouteTrip => ({
  id: 't1',
  label: 'Viaje 1',
  kind: 'ruta',
  kmStart: null,
  kmEnd: null,
  stops,
});

const cart = (stop: number, storeId: string, dock: Cart['dock'], blocked = false): Cart => ({
  stop,
  storeId,
  dock,
  blocked,
});

describe('load-model · reference facility (spec §2)', () => {
  it('is the SUPSA platform: entry 160 and docks D 0 · E 25 · C 40 · G 85 · B 90 · A 230 · F 430', () => {
    expect(DEFAULT_FACILITY).toEqual({
      id: 'supsa',
      entry: 160,
      docks: { D: 0, E: 25, C: 40, G: 85, B: 90, A: 230, F: 430 },
    });
  });
});

describe('load-model · distributeCarts', () => {
  it('spreads one cart per needed dock', () => {
    const docks: DockCode[] = ['A', 'B', 'C', 'E', 'F'];
    expect(distributeCarts(5, docks)).toEqual({ A: 1, B: 1, C: 1, E: 1, F: 1 });
  });

  it('gives the remainder to the first docks in canonical order', () => {
    expect(distributeCarts(3, ['A', 'B'])).toEqual({ A: 2, B: 1 });
    expect(distributeCarts(2, ['E'])).toEqual({ E: 2 });
  });

  it('returns nothing without carts or docks', () => {
    expect(distributeCarts(0, ['E'])).toEqual({});
    expect(distributeCarts(4, [])).toEqual({});
  });
});

describe('load-model · stopToPlanStop / tripToPlanInput', () => {
  it('maps a route stop to a planner stop with carts per dock', () => {
    expect(stopToPlanStop(stop('28', ['V'], 4))).toEqual({
      id: '28',
      types: ['V'],
      carts: { E: 4 },
    });
  });

  it('passes the facility and the options through to the planner input', () => {
    const routeTrip = trip([stop('28', ['V'], 2), stop('31', ['S', 'V', 'C', 'P'], 5)]);
    const facility: Facility = {
      id: 'gen',
      entry: 10,
      docks: { D: 0, E: 1, C: 2, G: 3, B: 4, A: 5, F: 6 },
    };
    const input = tripToPlanInput(routeTrip, facility, {
      capacity: 34,
      withEmpties: false,
      ice: true,
    });
    expect(input.facility).toEqual(facility);
    expect(input.capacity).toBe(34);
    expect(input.withEmpties).toBe(false);
    expect(input.ice).toBe(true);
    expect(input.stops).toEqual([
      { id: '28', types: ['V'], carts: { E: 2 } },
      { id: '31', types: ['S', 'V', 'C', 'P'], carts: { A: 1, B: 1, C: 1, E: 1, F: 1 } },
    ]);
  });
});

describe('load-model · planTrip', () => {
  it('plans with the domain planner and stays deterministic', () => {
    const routeTrip = trip([stop('28', ['V'], 2)]);
    const options = defaultLoadOptions(true);
    const first = planTrip(routeTrip, DEFAULT_FACILITY, options);
    const second = planTrip(routeTrip, DEFAULT_FACILITY, options);
    expect(first).toEqual(second);
    expect(first).toEqual(planLoad(tripToPlanInput(routeTrip, DEFAULT_FACILITY, options)));
  });

  it('visits only the needed docks before G when there are no empties', () => {
    const result = planTrip(
      trip([stop('28', ['V'], 2)]),
      DEFAULT_FACILITY,
      defaultLoadOptions(true),
    );
    expect(result.order).toEqual(['E', 'G']);
    expect(result.meters).toBe(270);
  });
});

describe('load-model · validation boundaries', () => {
  it('accepts a well-formed facility and rejects malformed input', () => {
    expect(parseFacility(DEFAULT_FACILITY)).toEqual(DEFAULT_FACILITY);
    expect(parseFacility('nope')).toBeNull();
    expect(parseFacility({ id: 'x', entry: -1, docks: DEFAULT_FACILITY.docks })).toBeNull();
    expect(parseFacility({ id: 'x', entry: 10, docks: { D: 0 } })).toBeNull();
  });

  it('accepts well-formed columns and rejects malformed input', () => {
    const columns = [[cart(1, '28', 'E')], [], []];
    expect(parseColumns(columns)).toEqual(columns);
    expect(parseColumns('nope')).toBeNull();
    expect(parseColumns([['nope']])).toBeNull();
    expect(parseColumns([[{ stop: 0, storeId: '28', dock: 'E', blocked: false }]])).toBeNull();
  });

  it('accepts well-formed orders and rejects malformed input', () => {
    expect(parseOrder(['D', 'F'])).toEqual(['D', 'F']);
    expect(parseOrder([])).toEqual([]);
    expect(parseOrder(['X'])).toBeNull();
    expect(parseOrder('D')).toBeNull();
  });
});

describe('load-model · alternative texts', () => {
  it('describes the truck columns with counts and empty columns', () => {
    expect(
      describeColumns([[cart(1, '28', 'E'), cart(2, '31', 'A')], [cart(1, '19', 'F')], []]),
    ).toBe('Camión visto desde arriba: columna 1, 2 carros; columna 2, 1 carro; columna 3 vacía.');
  });

  it('describes the facility map with dock positions and the visit order', () => {
    const text = describeFacilityMap(DEFAULT_FACILITY, ['D', 'F']);
    expect(text).toContain('D (Descarga) a 0 m');
    expect(text).toContain('F (Carne) a 430 m');
    expect(text).toContain('entrada a 160 m');
    expect(text).toContain('Orden de visita: D → F');
  });

  it('mentions a missing visit order instead of staying silent', () => {
    expect(describeFacilityMap(DEFAULT_FACILITY, [])).toContain('Orden de visita: ninguno');
    expect(describeOrder(['C', 'F'])).toBe('C → F');
  });
});

describe('load-model · store labels and names', () => {
  it('uppercases the shop code and strips the catalog name prefix', () => {
    expect(storeLabel('28')).toBe('28');
    expect(storeName('01')).toBe('PLAÇA LA SAL');
    expect(storeName('zz')).toBe('zz');
  });
});

describe('load-model · internal trips (RFC FR-D4)', () => {
  it('builds the neveras card D → F', () => {
    const card = internalTripCard('neveras', DEFAULT_FACILITY);
    expect(card.order).toEqual(['D', 'F']);
    expect(card.meters).toBe(860);
    expect(card.steps).toEqual([
      'D · Descarga: cargar las neveras',
      'F · Carne: dejar las neveras',
    ]);
    expect(card.note).toContain('no pasa por G');
  });

  it('builds the hielo card C → F', () => {
    const card = internalTripCard('hielo', DEFAULT_FACILITY);
    expect(card.order).toEqual(['C', 'F']);
    expect(card.meters).toBe(780);
    expect(card.steps).toEqual(['C · Pescado: cargar el hielo', 'F · Carne: dejar el hielo']);
    expect(card.note).toContain('no pasa por D');
  });
});

describe('load-model · orderSteps', () => {
  it('lists the carts of every stop per column, plus the G office step', () => {
    const routeTrip = trip([stop('28', ['V'], 2), stop('19', ['C'], 2)]);
    const result = planTrip(routeTrip, DEFAULT_FACILITY, defaultLoadOptions(true));
    const steps = orderSteps(result, routeTrip, false);
    expect(steps.some((step) => step.startsWith('E · Verdura: '))).toBe(true);
    expect(steps.some((step) => step.startsWith('G · Oficina: descarga de '))).toBe(true);
    expect(steps.some((step) => step.includes('col. '))).toBe(true);
  });

  it('announces the ice actions at C and F when ice is on', () => {
    const routeTrip = trip([stop('28', ['V'], 2)]);
    const result = planTrip(routeTrip, DEFAULT_FACILITY, {
      capacity: 30,
      withEmpties: false,
      ice: true,
    });
    const steps = orderSteps(result, routeTrip, true);
    expect(steps.some((step) => step.startsWith('C · Pescado: cargar hielo'))).toBe(true);
    expect(steps.some((step) => step.startsWith('F · Carne: dejar el hielo'))).toBe(true);
  });
});

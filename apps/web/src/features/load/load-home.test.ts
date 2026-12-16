// @vitest-environment happy-dom
/**
 * bp-load-home tests (T-024): the Carga orchestration over the active route
 * trip — invitation, internal neveras/carros trips, planner + dock map wiring
 * and the empties default (not on the first trip of a shift).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import './load-home.js';
import type { LoadType } from '@buskplu/schema';
import type { BpDockMap } from './bp-dock-map.js';
import type { BpLoadPlanner } from './bp-load-planner.js';
import type { RouteStop, RouteTrip } from '../route/route-model.js';
import { ROUTE_STORAGE_KEY } from '../route/trips-adapter.js';
import { DEFAULT_FACILITY, planTrip } from './load-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const stop = (storeId: string, types: LoadType[], carts: number): RouteStop => ({
  storeId,
  types,
  carts,
  done: false,
});

const trip = (id: string, kind: RouteTrip['kind'], stops: readonly RouteStop[]): RouteTrip => ({
  id,
  label: `Viaje ${id}`,
  kind,
  kmStart: null,
  kmEnd: null,
  stops,
});

function seed(trips: readonly RouteTrip[], activeId: string): void {
  localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify({ trips, activeId }));
}

function makeHome(): HTMLElement {
  const el = document.createElement('bp-load-home');
  document.body.append(el);
  return el;
}

function planner(home: HTMLElement): BpLoadPlanner {
  const node = home.querySelector('bp-load-planner');
  if (!node) throw new Error('missing bp-load-planner');
  return node as BpLoadPlanner;
}

function dockMap(home: HTMLElement): BpDockMap {
  const node = home.querySelector('bp-dock-map');
  if (!node) throw new Error('missing bp-dock-map');
  return node as BpDockMap;
}

beforeEach(() => {
  localStorage.removeItem(ROUTE_STORAGE_KEY);
});

describe('bp-load-home', () => {
  it('invites to create a trip when the route is empty', async () => {
    const home = makeHome();
    await settled();
    await settled();
    expect(home.textContent).toContain('Todavía no hay viajes');
    expect(home.querySelector('bp-load-planner')?.hasAttribute('hidden')).toBe(true);
  });

  it('shows the internal neveras trip with its dock map', async () => {
    seed([trip('n1', 'neveras', [])], 'n1');
    const home = makeHome();
    await settled();
    await settled();
    expect(home.textContent).toContain('D · Descarga: cargar las neveras');
    expect(home.textContent).toContain('F · Carne: dejar las neveras');
    expect(home.textContent).toContain('860 m');
    expect(dockMap(home).order).toEqual(['D', 'F']);
    expect(home.querySelector('bp-load-planner')?.hasAttribute('hidden')).toBe(true);
  });

  it('explains that a carros trip needs no load plan', async () => {
    seed([trip('c1', 'carros', [])], 'c1');
    const home = makeHome();
    await settled();
    await settled();
    expect(home.textContent).toContain('no necesita plan de carga');
    expect(home.querySelector('bp-load-planner')?.hasAttribute('hidden')).toBe(true);
  });

  it('mounts the planner and the dock map for a route trip', async () => {
    const routeTrip = trip('t1', 'ruta', [stop('28', ['V'], 2), stop('19', ['C'], 2)]);
    seed([routeTrip], 't1');
    const home = makeHome();
    await settled();
    await settled();
    expect(planner(home).trip?.id).toBe('t1');
    const expected = planTrip(routeTrip, DEFAULT_FACILITY, {
      capacity: 30,
      withEmpties: false,
      ice: false,
    });
    expect(dockMap(home).order).toEqual(expected.order);
  });

  it('defaults withEmpties off on the first trip of the shift', async () => {
    seed(
      [trip('t1', 'ruta', []), trip('t2', 'ruta', [])],
      't1',
    );
    const home = makeHome();
    await settled();
    await settled();
    expect(planner(home).getAttribute('empties')).toBe('false');
  });

  it('defaults withEmpties on from the second trip of the shift', async () => {
    seed(
      [trip('t1', 'ruta', []), trip('t2', 'ruta', [])],
      't2',
    );
    const home = makeHome();
    await settled();
    await settled();
    expect(planner(home).getAttribute('empties')).toBe('true');
  });

  it('updates the dock map order when the planner options change', async () => {
    const routeTrip = trip('t1', 'ruta', [stop('28', ['V'], 2)]);
    seed([routeTrip], 't1');
    const home = makeHome();
    await settled();
    await settled();
    const ice = planner(home).querySelector('input[data-opt="ice"]') as HTMLInputElement;
    ice.click();
    await settled();
    await settled();
    expect(planner(home).getAttribute('ice')).toBe('true');
    expect(dockMap(home).order).toContain('C');
    expect(dockMap(home).order).toContain('F');
    expect(dockMap(home).order.indexOf('C')).toBeLessThan(dockMap(home).order.indexOf('F'));
  });
});

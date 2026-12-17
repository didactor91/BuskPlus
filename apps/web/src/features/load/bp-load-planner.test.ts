// @vitest-environment happy-dom
/**
 * bp-load-planner tests (T-024): computes and renders the plan for the given
 * options, announces blocked/over states with icon AND text, keeps the
 * empties distribution collapsed by default and emits `change` on options.
 */
import { describe, expect, it } from 'vitest';
import './bp-load-planner.js';
import type { LoadType } from '@buskplu/schema';
import type { BpLoadPlanner, BpLoadPlannerChangeDetail } from './bp-load-planner.js';
import type { BpTruckView } from './bp-truck-view.js';
import type { RouteStop, RouteTrip } from '../route/route-model.js';
import { DEFAULT_FACILITY, dockName, planTrip } from './load-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const stop = (storeId: string, types: LoadType[], carts: number): RouteStop => ({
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

const OPTIONS = { capacity: 30 as const, withEmpties: true, ice: false };

function makePlanner(): BpLoadPlanner {
  const el = document.createElement('bp-load-planner') as BpLoadPlanner;
  document.body.append(el);
  return el;
}

function status(planner: BpLoadPlanner): Element {
  const node = planner.querySelector('[role="status"]');
  if (!node) throw new Error('missing status');
  return node;
}

function truck(planner: BpLoadPlanner): BpTruckView {
  const node = planner.querySelector('bp-truck-view');
  if (!node) throw new Error('missing bp-truck-view');
  return node as BpTruckView;
}

function emptiesDetails(planner: BpLoadPlanner): HTMLDetailsElement {
  const node = planner.querySelector('details[data-detail="empties"]');
  if (!node) throw new Error('missing empties details');
  return node as HTMLDetailsElement;
}

function control(planner: BpLoadPlanner, key: string): HTMLInputElement | HTMLSelectElement {
  const node = planner.querySelector(`[data-opt="${key}"]`);
  if (!node) throw new Error(`missing control ${key}`);
  return node as HTMLInputElement | HTMLSelectElement;
}

describe('bp-load-planner', () => {
  it('renders the computed result for the given options', async () => {
    const planner = makePlanner();
    const routeTrip = trip([stop('28', ['V'], 2)]);
    planner.trip = routeTrip;
    planner.facility = DEFAULT_FACILITY;
    await settled();
    const expected = planTrip(routeTrip, DEFAULT_FACILITY, OPTIONS);
    expect(planner.textContent).toContain(`Orden: ${expected.order.join(' → ')}`);
    expect(planner.textContent).toContain(`${expected.meters} m`);
    expect(planner.textContent).toContain(`${expected.columns.flat().length} / 30 carros`);
    const firstDock = expected.order[0];
    expect(firstDock).toBeDefined();
    expect(planner.textContent).toContain(`${firstDock} · ${dockName(firstDock ?? 'A')}`);
    expect(truck(planner).columns).toEqual(expected.columns);
  });

  it('matches the announced state to the computed plan', async () => {
    const planner = makePlanner();
    const routeTrip = trip([stop('28', ['V'], 2), stop('19', ['C'], 2)]);
    planner.trip = routeTrip;
    await settled();
    const result = planTrip(routeTrip, DEFAULT_FACILITY, OPTIONS);
    const text = status(planner).textContent ?? '';
    if (result.over > 0) expect(text).toContain(`Sobran ${result.over} carros`);
    else if (result.blocked > 0) expect(text).toContain(`${result.blocked} carros a reordenar`);
    else if (result.emptyMoves > 0) expect(text).toContain(`${result.emptyMoves} vacíos a mover`);
    else expect(text).toContain('✓ Se carga y se reparte sin mover carros');
  });

  it('announces surplus carts with icon and text, never color only', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['V'], 40)]);
    planner.facility = DEFAULT_FACILITY;
    await settled();
    const text = status(planner).textContent ?? '';
    expect(text).toContain('⚠');
    expect(text).toContain('Sobran 10 carros');
    expect(text).toContain('hace falta otro viaje');
  });

  it('renders the per-stop cart table for the trip', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['V'], 2), stop('19', ['C'], 3)]);
    await settled();
    const table = planner.querySelector('table[aria-label="Carros por tienda y muelle"]');
    expect(table).not.toBeNull();
    expect(table?.textContent).toContain('Tienda');
    expect(table?.textContent).toContain('Tipos');
    expect(table?.textContent).toContain('Muelles');
    expect(table?.textContent).toContain('Carros');
    expect(table?.textContent).toContain('28');
    expect(table?.textContent).toContain('19');
  });

  it('keeps the empties distribution collapsed by default', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['V'], 2), stop('19', ['C'], 2)]);
    await settled();
    const details = emptiesDetails(planner);
    expect(details.hasAttribute('open')).toBe(false);
    expect(details.querySelector('summary')?.textContent).toContain(
      'Reparto: dónde van los vacíos',
    );
    const result = planTrip(
      trip([stop('28', ['V'], 2), stop('19', ['C'], 2)]),
      DEFAULT_FACILITY,
      OPTIONS,
    );
    for (const step of result.deliverySteps) {
      expect(details.textContent).toContain(`${step.stop}.`);
      expect(details.textContent).toContain('Vacíos →');
    }
  });

  it('shows the internal ice trip when there are no store carts and ice is on', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['RC'], 3)]);
    planner.facility = DEFAULT_FACILITY;
    planner.setAttribute('ice', 'true');
    await settled();
    expect(planner.textContent).toContain('C · Pescado: cargar el hielo');
    expect(planner.textContent).toContain('F · Carne: dejar el hielo');
    expect(planner.textContent).toContain('780 m');
    expect(planner.textContent).toContain('no pasa por D');
    expect(truck(planner).hidden).toBe(true);
  });

  it('asks for carts when there are none and ice is off', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['RC'], 3)]);
    await settled();
    expect(planner.textContent).toContain('No hay carros que cargar');
  });

  it('shows the no-trip state without a trip', async () => {
    const planner = makePlanner();
    planner.trip = null;
    await settled();
    expect(planner.textContent).toContain('No hay viaje activo');
  });

  it('ignores a malformed trip instead of throwing', async () => {
    const planner = makePlanner();
    planner.trip = { nope: true } as unknown as RouteTrip;
    await settled();
    expect(planner.textContent).toContain('No hay viaje activo');
  });

  it('emits change with the option values when an option changes', async () => {
    const planner = makePlanner();
    planner.trip = trip([stop('28', ['V'], 2)]);
    await settled();
    const events: BpLoadPlannerChangeDetail[] = [];
    planner.addEventListener('change', (event) => {
      events.push((event as CustomEvent<BpLoadPlannerChangeDetail>).detail);
    });

    const ice = control(planner, 'ice') as HTMLInputElement;
    ice.click();
    await settled();
    expect(events.at(-1)).toEqual({ capacity: 30, withEmpties: true, ice: true });
    expect(planner.getAttribute('ice')).toBe('true');

    const capacity = control(planner, 'capacity') as HTMLSelectElement;
    capacity.value = '34';
    capacity.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expect(events.at(-1)).toEqual({ capacity: 34, withEmpties: true, ice: true });
    expect(planner.getAttribute('capacity')).toBe('34');

    const empties = control(planner, 'empties') as HTMLInputElement;
    empties.click();
    await settled();
    expect(events.at(-1)).toEqual({ capacity: 34, withEmpties: false, ice: true });
    expect(planner.getAttribute('empties')).toBe('false');
  });

  it('labels the options group and keeps 44px touch targets', async () => {
    const planner = makePlanner();
    await settled();
    expect(planner.textContent).toContain('Llevo vacíos');
    expect(planner.textContent).toContain('Hielo');
    expect(planner.textContent).toContain('Capacidad');
    expect(planner.querySelector('style')?.textContent).toContain('min-height: 44px');
  });
});

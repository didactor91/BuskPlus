// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import '../route/route-home.js';
import './plan-home.js';
import { indexedDbPlanAdapter } from './plan-adapter.js';
import { idbDelete } from '../../storage/indexeddb.js';
import { emptyPlanWeek, type PlanWeek } from './plan-model.js';
import type { BpPlanWeek } from './bp-plan-week.js';
import type { RouteState } from '../route/route-model.js';

const ROUTE_KEY = 'buskplu-route';

const routeState = (over: Partial<RouteState> = {}): RouteState => ({
  trips: [
    {
      id: 't1',
      label: 'Viaje 1',
      kind: 'ruta',
      kmStart: 100,
      kmEnd: null,
      stops: [{ storeId: '02', types: ['S', 'V'], carts: 2, done: false }],
    },
  ],
  activeId: 't1',
  ...over,
});

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

async function makeHome(route: RouteState | null, plan: PlanWeek | null): Promise<HTMLElement> {
  await idbDelete('trips', ROUTE_KEY);
  localStorage.setItem(ROUTE_KEY, route === null ? '' : JSON.stringify(route));
  await indexedDbPlanAdapter().save(plan ?? emptyPlanWeek());
  const home = document.createElement('bp-plan-home');
  document.body.append(home);
  await settled();
  return home;
}

const planWeek = (el: HTMLElement): BpPlanWeek => el.querySelector('bp-plan-week') as BpPlanWeek;

const messageOf = (el: HTMLElement): string =>
  el.querySelector('[data-plan-message]')?.textContent ?? '';

const persistedPlan = async (): Promise<PlanWeek> => {
  await settled();
  return (await indexedDbPlanAdapter().load()) ?? emptyPlanWeek();
};

describe('bp-plan-home', () => {
  it('shows the weekly template of the persisted plan', async () => {
    const home = await makeHome(routeState(), {
      ...emptyPlanWeek(),
      day: 2,
      shift: 'M',
      entries: {
        '2M': [
          {
            name: 'Martes mañana',
            load: '',
            note: '',
            kind: 'ruta',
            stops: [{ storeId: '28', types: ['C'] }],
          },
        ],
      },
    });
    const items = [...planWeek(home).querySelectorAll('[data-plan-entry]')].map(
      (li) => li.textContent,
    );
    expect(items).toEqual(['1. Martes mañana']);
    localStorage.removeItem(ROUTE_KEY);
  });

  it('save: stores the active Mi Ruta trip as a template of the chosen day/shift', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    planWeek(home).querySelector<HTMLButtonElement>('[data-day="3"]')?.click();
    planWeek(home).querySelector<HTMLButtonElement>('[data-shift="M"]')?.click();
    planWeek(home).querySelector<HTMLButtonElement>('[data-act="save"]')?.click();
    await vi.waitFor(async () => {
      const week = await persistedPlan();
      expect(week.entries['3M']?.[0]?.name).toBe('Viaje 1');
    });
    expect(messageOf(home)).toContain('guardada');
    localStorage.removeItem(ROUTE_KEY);
  });

  it('save without an active trip keeps the plan untouched and explains why', async () => {
    const home = await makeHome(routeState({ activeId: null }), emptyPlanWeek());
    planWeek(home).querySelector<HTMLButtonElement>('[data-act="save"]')?.click();
    await settled();
    expect((await persistedPlan()).entries).toEqual({});
    expect(messageOf(home)).toContain('Mi Ruta');
    localStorage.removeItem(ROUTE_KEY);
  });

  it('load: creates route trips from the planned trips of the chosen day/shift', async () => {
    const home = await makeHome(routeState(), {
      ...emptyPlanWeek(),
      day: 4,
      shift: 'T',
      entries: {
        '4T': [
          {
            name: 'Jueves tarde',
            load: 'T',
            note: '',
            kind: 'neveras',
            stops: [{ storeId: '28', types: ['C', 'P'] }],
          },
        ],
      },
    });
    planWeek(home).querySelector<HTMLButtonElement>('[data-day="4"]')?.click();
    planWeek(home).querySelector<HTMLButtonElement>('[data-shift="T"]')?.click();
    planWeek(home).querySelector<HTMLButtonElement>('[data-act="load"]')?.click();
    await vi.waitFor(() => {
      expect(messageOf(home)).toContain('Cargados');
    });
    const persisted = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState;
    expect(persisted.trips).toHaveLength(2);
    const loaded = persisted.trips[1];
    expect(loaded?.label).toBe('Jueves tarde');
    expect(loaded?.kind).toBe('neveras');
    expect(loaded?.stops[0]?.storeId).toBe('28');
    expect(loaded?.stops[0]?.types).toEqual(['C', 'P']);
    // createTrip continues from the previous trip's kmEnd; none is closed yet.
    expect(loaded?.kmStart).toBeNull();
    localStorage.removeItem(ROUTE_KEY);
  });

  it('load with an empty slot only reports the empty state', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    planWeek(home).querySelector<HTMLButtonElement>('[data-act="load"]')?.click();
    await settled();
    const persisted = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState;
    expect(persisted.trips).toHaveLength(1);
    expect(messageOf(home)).toContain('Sin viajes');
    localStorage.removeItem(ROUTE_KEY);
  });
});

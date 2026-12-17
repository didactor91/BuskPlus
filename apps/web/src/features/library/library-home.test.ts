// @vitest-environment happy-dom
/// <reference types="node" />
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../route/route-home.js';
import '../plan/plan-home.js';
import './library-home.js';
import { indexedDbPlanAdapter } from '../plan/plan-adapter.js';
import { idbDelete } from '../../storage/indexeddb.js';
import { indexedDbLibraryAdapter } from './library-adapter.js';
import { encryptJson } from './backup-crypto.js';
import { buildBackupPayload } from './backup.js';
import { emptyPlanWeek, type PlanWeek } from '../plan/plan-model.js';
import type { LibraryState } from './library-model.js';
import type { RouteState } from '../route/route-model.js';
import type { BpLibrary } from './bp-library.js';

const ROUTE_KEY = 'buskplu-route';

const routeState = (): RouteState => ({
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
});

const v11Backup = (): string =>
  JSON.stringify({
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
          note: '',
          kind: 'ruta',
          kmStart: 100,
          kmEnd: 180,
          stops: [{ id: '02', types: ['S', 'V'], carros: 3, nevera: true }],
        },
      ],
      active: 't5',
      plan: { name: 'Ruta 9', day: 2, shift: 'M', t: {} },
    },
    lib: [],
  });

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

async function makeHome(route: RouteState | null, plan: PlanWeek | null): Promise<HTMLElement> {
  localStorage.setItem(ROUTE_KEY, route === null ? '' : JSON.stringify(route));
  await indexedDbPlanAdapter().save(plan ?? emptyPlanWeek());
  await indexedDbLibraryAdapter().save({ items: [] });
  const home = document.createElement('bp-library-home');
  document.body.append(home);
  await settled();
  return home;
}

const libComponent = (home: HTMLElement): BpLibrary =>
  home.querySelector('bp-library') as BpLibrary;

const messageOf = (home: HTMLElement): string =>
  home.querySelector('[data-library-message]')?.textContent ?? '';

const persistedLibrary = async (): Promise<LibraryState> =>
  (await indexedDbLibraryAdapter().load()) ?? { items: [] };

afterEach(async () => {
  await idbDelete('trips', ROUTE_KEY);
  localStorage.removeItem(ROUTE_KEY);
  vi.unstubAllGlobals();
});

describe('bp-library-home', () => {
  it('save route: adds a route item from the current Mi Ruta and persists it', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    libComponent(home).querySelector<HTMLButtonElement>('[data-act="save-route"]')?.click();
    await vi.waitFor(async () => {
      expect((await persistedLibrary()).items).toHaveLength(1);
    });
    expect((await persistedLibrary()).items[0]?.kind).toBe('route');
    expect((await persistedLibrary()).items[0]?.data).toEqual({ trips: routeState().trips });
    expect(libComponent(home).querySelectorAll('[data-lib-item]')).toHaveLength(1);
    expect(messageOf(home)).toContain('Guardada');
  });

  it('save plan: adds a plan item with the weekly template', async () => {
    const home = await makeHome(routeState(), {
      ...emptyPlanWeek(),
      name: 'Ruta 9',
      entries: { '2M': [{ name: 'M', load: '', note: '', kind: 'ruta', stops: [] }] },
    });
    libComponent(home).querySelector<HTMLButtonElement>('[data-act="save-plan"]')?.click();
    await vi.waitFor(async () => {
      expect((await persistedLibrary()).items).toHaveLength(1);
    });
    expect((await persistedLibrary()).items[0]).toMatchObject({ kind: 'plan', name: 'Ruta 9' });
  });

  it('delete: removes one saved item from the library', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    libComponent(home).querySelector<HTMLButtonElement>('[data-act="save-route"]')?.click();
    await vi.waitFor(async () => {
      expect((await persistedLibrary()).items).toHaveLength(1);
    });
    libComponent(home).querySelector<HTMLButtonElement>('[data-act="delete-item"]')?.click();
    await vi.waitFor(async () => {
      expect((await persistedLibrary()).items).toHaveLength(0);
    });
  });

  it('import: restores a v11 backup into route, plan and library', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    libComponent(home).dispatchEvent(
      new CustomEvent('import', { detail: { text: v11Backup(), passphrase: '' }, bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(messageOf(home)).toContain('restaurada');
    });
    const persisted = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState;
    expect(persisted.trips[0]?.id).toBe('t5');
    expect(persisted.trips[0]?.kmEnd).toBe(180);
    expect(persisted.trips[0]?.stops[0]?.carts).toBe(3);
    expect(persisted.activeId).toBe('t5');
    expect((await indexedDbPlanAdapter().load())?.name).toBe('Ruta 9');
  });

  it('import: rejects a file that is not a BuskPlu backup and keeps state untouched', async () => {
    const home = await makeHome(routeState(), emptyPlanWeek());
    libComponent(home).dispatchEvent(
      new CustomEvent('import', { detail: { text: '{"nope":1}', passphrase: '' }, bubbles: true }),
    );
    await vi.waitFor(() => {
      expect(messageOf(home)).toContain('no válido');
    });
    const persisted = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState;
    expect(persisted.trips[0]?.id).toBe('t1');
  });

  it('import: round-trips an encrypted backup and fails with a wrong passphrase', async () => {
    vi.stubGlobal('crypto', webcrypto);
    const payload = buildBackupPayload({
      route: routeState(),
      plan: emptyPlanWeek(),
      library: { items: [] },
      at: 3,
    });
    const encrypted = await encryptJson(payload, 'clave-correcta');

    const home = await makeHome(routeState(), emptyPlanWeek());
    libComponent(home).dispatchEvent(
      new CustomEvent('import', {
        detail: { text: encrypted, passphrase: 'clave-errónea' },
        bubbles: true,
      }),
    );
    await vi.waitFor(() => {
      expect(messageOf(home)).toContain('Contraseña');
    });
    expect((JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState).trips[0]?.id).toBe(
      't1',
    );

    libComponent(home).dispatchEvent(
      new CustomEvent('import', {
        detail: { text: encrypted, passphrase: 'clave-correcta' },
        bubbles: true,
      }),
    );
    await vi.waitFor(() => {
      expect(messageOf(home)).toContain('restaurada');
    });
    const persisted = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? '{}') as RouteState;
    expect(persisted.trips[0]?.id).toBe('t1');
    expect(persisted.trips[0]?.label).toBe('Viaje 1');
  });
});

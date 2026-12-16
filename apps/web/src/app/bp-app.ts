/**
 * bp-app: application shell (TDD §5.2) — header with bp-tabs, skip link
 * to the main landmark, and the router outlet. Light DOM so the skip link
 * and main landmark participate in the page's accessibility tree.
 */

import { BaseElement } from '../core/base-element.js';
import { createRouter, type RouteDefinition, type Router } from '../core/router.js';
import './bp-tabs.js';
import type { BpTabs, BpTabsChangeDetail } from './bp-tabs.js';

const TAG = 'bp-app';

interface TabRoute {
  readonly value: string;
  readonly label: string;
  readonly path: string;
  readonly load: () => Promise<HTMLElement>;
}

const TAB_ROUTES: readonly TabRoute[] = [
  { value: 'tiendas', label: 'Tiendas', path: '/', load: lazyView('bp-tiendas-view', () => import('./views/tiendas-view.js')) },
  { value: 'ruta', label: 'Mi Ruta', path: '/ruta', load: lazyView('bp-ruta-view', () => import('./views/ruta-view.js')) },
  { value: 'plan', label: 'Plan', path: '/plan', load: lazyView('bp-plan-view', () => import('./views/plan-view.js')) },
  { value: 'guardadas', label: 'Guardadas', path: '/guardadas', load: lazyView('bp-guardadas-view', () => import('./views/guardadas-view.js')) },
  { value: 'carga', label: 'Carga', path: '/carga', load: lazyView('bp-carga-view', () => import('./views/carga-view.js')) },
];

function lazyView(tag: string, load: () => Promise<unknown>): () => Promise<HTMLElement> {
  return async () => {
    await load();
    return document.createElement(tag);
  };
}

const routeDefinitions = (): readonly RouteDefinition[] =>
  TAB_ROUTES.map((route) => ({ path: route.path, title: route.label, load: route.load }));

const valueForPath = (path: string): string => {
  const match = TAB_ROUTES.find((route) => route.path === path);
  return match?.value ?? 'tiendas';
};

const pathForValue = (value: string): string => {
  const match = TAB_ROUTES.find((route) => route.value === value);
  return match?.path ?? '/';
};

export class BpApp extends BaseElement {
  #router: Router | null = null;

  static get is(): string {
    return TAG;
  }

  override connectedCallback(): void {
    if (this.#router !== null) return;
    this.#buildShell();
    this.#startRouter();
  }

  override disconnectedCallback(): void {
    this.#router?.destroy();
    this.#router = null;
    super.disconnectedCallback();
  }

  #buildShell(): void {
    this.textContent = '';
    const skip = document.createElement('a');
    skip.className = 'bp-skip';
    skip.href = '#bp-main';
    skip.textContent = 'Saltar al contenido';
    const header = document.createElement('header');
    header.className = 'bp-header';
    const title = document.createElement('h1');
    title.className = 'bp-title';
    title.textContent = 'BuskPlu';
    const tabs = document.createElement('bp-tabs') as BpTabs;
    tabs.className = 'bp-tablist';
    tabs.setAttribute('items', JSON.stringify(
      TAB_ROUTES.map((route) => ({ value: route.value, label: route.label })),
    ));
    header.append(title, tabs);
    const main = document.createElement('main');
    main.id = 'bp-main';
    main.className = 'bp-main';
    main.setAttribute('tabindex', '-1');
    const outlet = document.createElement('div');
    outlet.className = 'bp-outlet';
    main.append(outlet);
    this.append(skip, header, main);
  }

  #startRouter(): void {
    const outlet = this.querySelector<HTMLElement>('.bp-outlet');
    const tabs = this.querySelector('bp-tabs');
    if (!outlet || !tabs) return;
    const router = createRouter({
      outlet,
      routes: routeDefinitions(),
      fallbackPath: '/',
    });
    this.#router = router;

    router.start();

    this.listen(tabs as BpTabs, 'change', (event) => {
      const detail = (event as CustomEvent<BpTabsChangeDetail>).detail;
      if (!detail) return;
      void router.navigate(pathForValue(detail.value));
    });

    this.listen(window, 'popstate', () => {
      (tabs as BpTabs).selectValue(valueForPath(normalizedPath()));
    });

    (tabs as BpTabs).selectValue(valueForPath(normalizedPath()));
  }
}

const normalizedPath = (): string => {
  const raw = location.pathname;
  const cleaned = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
  return cleaned === '' ? '/' : cleaned;
};

customElements.define(TAG, BpApp);

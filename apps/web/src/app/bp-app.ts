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
  {
    value: 'tiendas',
    label: 'Tiendas',
    path: '/',
    load: lazyView('bp-tiendas-view', () => import('./views/tiendas-view.js')),
  },
  {
    value: 'ruta',
    label: 'Mi Ruta',
    path: '/ruta',
    load: lazyView('bp-ruta-view', () => import('./views/ruta-view.js')),
  },
  {
    value: 'plan',
    label: 'Plan',
    path: '/plan',
    load: lazyView('bp-plan-view', () => import('./views/plan-view.js')),
  },
  {
    value: 'guardadas',
    label: 'Guardadas',
    path: '/guardadas',
    load: lazyView('bp-guardadas-view', () => import('./views/guardadas-view.js')),
  },
  {
    value: 'carga',
    label: 'Carga',
    path: '/carga',
    load: lazyView('bp-carga-view', () => import('./views/carga-view.js')),
  },
];

/** Public informative landing (T-230, RFC FR-P1): its own route, not a tab. */
const LANDING_ROUTE: RouteDefinition = {
  path: '/bienvenida',
  title: 'Bienvenida',
  load: lazyView('bp-landing-view', () => import('./views/landing-view.js')),
};

/** Admin tables (T-210, RFC FR-A1/A2): own route after the landing one. */
const ADMIN_ROUTE: RouteDefinition = {
  path: '/admin',
  title: 'Admin',
  load: lazyView('bp-admin-view', () => import('./views/admin-view.js')),
};

function lazyView(tag: string, load: () => Promise<unknown>): () => Promise<HTMLElement> {
  return async () => {
    await load();
    return document.createElement(tag);
  };
}

const routeDefinitions = (): readonly RouteDefinition[] => [
  ...TAB_ROUTES.map((route) => ({ path: route.path, title: route.label, load: route.load })),
  LANDING_ROUTE,
  ADMIN_ROUTE,
];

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
    tabs.setAttribute(
      'items',
      JSON.stringify(TAB_ROUTES.map((route) => ({ value: route.value, label: route.label }))),
    );
    header.append(title, tabs);
    // Visible entry points outside the tab list (T-230 landing, T-210 admin):
    // ordinary links so the app tabs stay untouched. Inline styles because
    // app.css is shared shell styling this feature must not edit.
    const landingLink = document.createElement('a');
    landingLink.className = 'bp-landing-link';
    landingLink.href = '/bienvenida';
    landingLink.dataset.route = '';
    landingLink.textContent = 'Info';
    const adminLink = document.createElement('a');
    adminLink.className = 'bp-admin-link';
    adminLink.href = '/admin';
    adminLink.dataset.route = '';
    adminLink.textContent = 'Admin';
    for (const link of [landingLink, adminLink]) {
      Object.assign(link.style, {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '44px',
        minWidth: '44px',
        margin: '8px 8px 12px 0',
        padding: '0 14px',
        border: '1px solid var(--line)',
        borderRadius: 'var(--r-s)',
        background: 'var(--surface)',
        color: 'var(--accent-text)',
        font: 'inherit',
        fontWeight: '600',
        textDecoration: 'none',
      });
    }
    const main = document.createElement('main');
    main.id = 'bp-main';
    main.className = 'bp-main';
    main.setAttribute('tabindex', '-1');
    const outlet = document.createElement('div');
    outlet.className = 'bp-outlet';
    main.append(outlet);
    this.append(skip, header, landingLink, adminLink, main);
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

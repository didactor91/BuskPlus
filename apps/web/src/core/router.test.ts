// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { createRouter, type RouteDefinition } from './router.js';

const view = (heading: string) => {
  const el = document.createElement('div');
  el.innerHTML = `<h2 data-focus tabindex="-1">${heading}</h2><p>${heading} contenido</p>`;
  return el;
};

const routes: readonly RouteDefinition[] = [
  { path: '/', title: 'Tiendas', load: async () => view('Tiendas') },
  { path: '/ruta', title: 'Mi Ruta', load: async () => view('Mi Ruta') },
  { path: '/plan', title: 'Plan', load: async () => view('Plan') },
];

function makeRouter(
  extra: Partial<{ fallbackPath: string; routes: readonly RouteDefinition[] }> = {},
) {
  const outlet = document.createElement('div');
  document.body.append(outlet);
  const router = createRouter({
    outlet,
    routes: extra.routes ?? routes,
    fallbackPath: extra.fallbackPath ?? '/',
  });
  return { outlet, router };
}

describe('createRouter', () => {
  it('lazily mounts the initial route and sets the document title', async () => {
    history.replaceState(null, '', '/');
    const { outlet, router } = makeRouter();
    router.start();
    await router.navigationDone();
    expect(outlet.querySelector('h2')?.textContent).toBe('Tiendas');
    expect(document.title).toBe('Tiendas · BuskPlu');
  });

  it('focuses the route heading after navigation', async () => {
    history.replaceState(null, '', '/');
    const { router } = makeRouter();
    router.start();
    await router.navigationDone();
    const active = document.activeElement;
    expect(active?.hasAttribute('data-focus')).toBe(true);
    expect(router.current).toBe('/');
  });

  it('mounts the new route on navigate() and drops the old one', async () => {
    history.replaceState(null, '', '/');
    const { outlet, router } = makeRouter();
    router.start();
    await router.navigationDone();
    await router.navigate('/ruta');
    expect(outlet.querySelectorAll('h2').length).toBe(1);
    expect(outlet.querySelector('h2')?.textContent).toBe('Mi Ruta');
  });

  it('uses the fallback route for unknown paths', async () => {
    history.replaceState(null, '', '/');
    const { outlet, router } = makeRouter();
    router.start();
    await router.navigationDone();
    await router.navigate('/nope');
    expect(outlet.querySelector('h2')?.textContent).toBe('Tiendas');
    expect(router.current).toBe('/');
  });

  it('navigates back on popstate', async () => {
    history.replaceState(null, '', '/');
    const { outlet, router } = makeRouter();
    router.start();
    await router.navigationDone();
    await router.navigate('/plan');
    expect(outlet.querySelector('h2')?.textContent).toBe('Plan');
    history.back();
    await router.navigationDone();
    expect(outlet.querySelector('h2')?.textContent).toBe('Tiendas');
  });

  it('ignores browser history after destroy()', async () => {
    history.replaceState(null, '', '/');
    const { outlet, router } = makeRouter();
    router.start();
    await router.navigationDone();
    await router.navigate('/plan');
    router.destroy();
    history.back();
    await router.navigationDone();
    expect(outlet.querySelector('h2')?.textContent).toBe('Plan');
  });
});

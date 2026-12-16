/**
 * T-027 · TDD §5.3 / RFC §4.2 offline (PWA, T-025): el service worker
 * precachea el shell y la pestaña sigue funcionando sin red.
 *
 * KNOWN APP BUG (reported to parent, not fixed here):
 * apps/web/src/sw/sw-core.ts `handleFetch` — the network-first fallback for
 * navigations only consults RUNTIME_NAME; the shell document precached in
 * PRECACHE_NAME at install (sw.ts) is never matched. So an offline reload
 * right after the first online load returns 503 (offlineResponse) instead
 * of the cached shell. The "first session" test below stays red until the
 * fallback also checks the precache. The "warm session" test documents the
 * path that already works (a controlled online load stores the navigation
 * response in the runtime cache).
 */
import { expect, test } from '@playwright/test';
import { visibleStoreCard } from './helpers.js';

const waitSwController = (page: import('@playwright/test').Page): Promise<void> =>
  page
    .waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, {
      timeout: 20_000,
    })
    .then(() => undefined);

const assertShellWorks = async (page: import('@playwright/test').Page): Promise<void> => {
  await expect(page.getByRole('heading', { name: 'BuskPlu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiendas', exact: true })).toBeVisible();
  // La pestaña funciona offline: el buscador filtra el catálogo estático.
  await page.getByLabel('Buscar tienda por nombre, ID o ciudad').fill('28');
  await expect(visibleStoreCard(page)).toHaveCount(1);
};

test.describe('Offline (PWA)', () => {
  test('bug: tras la primera carga en línea, el shell debería servirse offline', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tiendas', exact: true })).toBeVisible();
    // El SW activa y reclama la página (clients.claim) en la primera carga.
    await waitSwController(page);

    await context.setOffline(true);
    await page.reload();
    await assertShellWorks(page);
  });

  test('con el SW ya al mando, offline + reload sirve el shell y la pestaña funciona', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await waitSwController(page);
    // Segunda carga ya controlada por el SW: la navegación queda en caché.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tiendas', exact: true })).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await assertShellWorks(page);

    // Y vuelta a estar en línea sin romper la sesión.
    await context.setOffline(false);
    await page.getByLabel('Buscar tienda por nombre, ID o ciudad').fill('CAMBRILS');
    await expect(visibleStoreCard(page)).toHaveCount(2);
  });
});

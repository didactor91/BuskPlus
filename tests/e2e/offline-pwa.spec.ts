/**
 * T-027 · TDD §5.3 / RFC §4.2 offline (PWA, T-025): el service worker
 * precachea el shell y la pestaña sigue funcionando sin red.
 *
 * Offline fallback (fixed in 405d74a): the network-first handler now checks the
 * runtime cache and then the precached shell (`PRECACHE_NAME`) installed by
 * the service worker, so an offline reload works both in a warm session and
 * right after the first online load.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { visibleStoreCard } from './helpers.js';

const waitSwController = (page: Page): Promise<void> =>
  page
    .waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, {
      timeout: 20_000,
    })
    .then(() => undefined);

const assertShellWorks = async (page: Page): Promise<void> => {
  await expect(page.getByRole('heading', { name: 'BuskPlu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiendas', exact: true })).toBeVisible();
  // La pestaña funciona offline: el buscador filtra el catálogo estático.
  await page.getByLabel('Buscar tienda por nombre, ID o ciudad').fill('28');
  await expect(visibleStoreCard(page)).toHaveCount(1);
};

test.describe('Offline (PWA)', () => {
  test('tras la primera carga en línea, el shell se sirve offline con sus assets', async ({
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

/**
 * T-027 · RFC FR-D4: Carga — orden de muelles, colocación en 3 columnas
 * iguales, vacíos y viajes internos. Verifies the computed result (table,
 * status, meta) and the truck view (`role="img"` with alternative text).
 *
 * Setup note: the cart stepper of Mi Ruta is currently broken in the built
 * app (style injection in the constructor, see fr-d2-mi-ruta.spec.ts), so
 * the trip fixture is seeded through the documented localStorage adapter
 * (`buskplu-route`) instead of the UI; everything under test here — the
 * planner, the truck view and the dock map — is driven through the UI.
 */
import { expect, test, type Page } from '@playwright/test';
import { openRoute } from './helpers.js';

const seedRouteTrip = (
  page: Page,
  stops: readonly { storeId: string; types: string[]; carts: number }[],
): void => {
  void page.addInitScript(
    (fixture: string) => {
      window.localStorage.setItem('buskplu-route', fixture);
    },
    JSON.stringify({
      trips: [
        {
          id: 'seed-ruta',
          label: 'Viaje 1',
          kind: 'ruta',
          kmStart: null,
          kmEnd: null,
          stops: stops.map((stop) => ({ ...stop, done: false })),
        },
      ],
      activeId: 'seed-ruta',
    }),
  );
};

test.describe('FR-D4 · Carga', () => {
  test('muestra el estado vacío sin viajes', async ({ page }) => {
    await openRoute(page, '/carga', 'Carga');
    await expect(page.locator('bp-load-home > .state')).toHaveText(
      'Todavía no hay viajes. Crea uno en Mi Ruta o carga el día desde Plan.',
    );
  });

  test('calcula el resultado y renderiza el camión visto desde arriba', async ({ page }) => {
    // 5 carros en la 28 (V) + 4 en la 19 (T): 9 carros → 3 columnas iguales.
    seedRouteTrip(page, [
      { storeId: '28', types: ['V'], carts: 5 },
      { storeId: '19', types: ['S', 'V', 'C', 'P'], carts: 4 },
    ]);

    await openRoute(page, '/carga', 'Carga');
    const planner = page.locator('bp-load-planner:not([hidden])');
    await expect(planner).toBeVisible();

    // Resultado calculado: total, reparto por columna y orden de muelles.
    await expect(planner.locator('.result .state')).toHaveText(
      '✓ Se carga y se reparte sin mover carros',
    );
    await expect(planner.locator('.result .meta')).toHaveText(
      '9 / 30 carros · 3 / 3 / 3 por columna · 410 m · Orden: A → B → C → E → G',
    );

    // Tabla de carros por tienda y muelle con las dos paradas.
    const table = planner.locator('table[aria-label="Carros por tienda y muelle"]');
    await expect(table).toBeVisible();
    await expect(table).toContainText('28');
    await expect(table).toContainText('19');

    // Camión: SVG accesible con role="img" y texto alternativo descriptivo.
    const truck = planner.locator('bp-truck-view svg[role="img"]');
    await expect(truck).toBeVisible();
    await expect(truck).toHaveAttribute(
      'aria-label',
      'Camión visto desde arriba: columna 1, 3 carros; columna 2, 3 carros; columna 3, 3 carros.',
    );

    // Plano de la plataforma con el orden del viaje activo.
    await expect(page.getByRole('heading', { name: 'Plano de la plataforma' })).toBeVisible();
    await expect(page.locator('bp-dock-map:not([hidden])')).toBeVisible();
  });

  test('viaje interno de neveras: tarjeta propia sin plan de carga', async ({ page }) => {
    // Los viajes internos (neveras) no se crean aún desde la UI (Mi Ruta
    // solo produce kind 'ruta'); se siembra el estado persistido que la app
    // lee y valida para ejercitar la rama interna con el navegador real.
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'buskplu-route',
        JSON.stringify({
          trips: [
            {
              id: 'seed-neveras',
              label: 'Neveras',
              kind: 'neveras',
              kmStart: 10,
              kmEnd: null,
              stops: [{ storeId: '28', types: ['V'], carts: 0, done: false }],
            },
          ],
          activeId: 'seed-neveras',
        }),
      );
    });

    await openRoute(page, '/carga', 'Carga');
    const internal = page.locator('bp-load-home .internal');
    await expect(internal.locator('h3')).toHaveText('Viaje interno de neveras');
    await expect(internal.locator('.meters')).toHaveText(/D .+ F .+ \d+ m/);
    await expect(internal.locator('ol li')).toHaveCount(2);
    await expect(page.locator('bp-load-planner')).toBeHidden();
    await expect(page.locator('bp-dock-map:not([hidden])')).toBeVisible();
  });
});

/**
 * T-027 · RFC FR-D1: buscar tiendas por nombre, ID o ciudad; llamar y abrir
 * mapa. Href checks only — no navigation. Runs against the production
 * build served by `vite preview` (playwright.config.ts webServer).
 *
 * KNOWN APP BUG (reported to parent, not fixed here):
 * apps/web/src/features/stores/bp-store-list.ts:14 imports the card module
 * only as a type (`import type { BpStoreCard }`), so in the built app
 * `customElements.define('bp-store-card', …)` never runs and every card
 * renders as an empty, un-upgraded element — no name, no `tel:` link, no
 * map link on the Tiendas tab. The card-content assertions below stay red
 * until that import becomes a real (value) import.
 */
import { expect, test, type Page } from '@playwright/test';
import { openRoute, visibleStoreCard } from './helpers.js';

const SEARCH = 'Buscar tienda por nombre, ID o ciudad';

const searchAndCount = async (page: Page, query: string): Promise<void> => {
  await page.getByLabel(SEARCH).fill(query);
  await expect(page.locator('bp-store-list .count')).not.toHaveText('');
};

test.describe('FR-D1 · Tiendas', () => {
  test.beforeEach(async ({ page }) => {
    await openRoute(page, '/', 'Tiendas');
  });

  test('busca por ID, nombre y ciudad con contador y estado vacío', async ({ page }) => {
    // Por ID: el "28" solo casa con la tienda 28 (los tokens numéricos no
    // miran direcciones) — el chip de ID sigue visible.
    await searchAndCount(page, '28');
    await expect(visibleStoreCard(page)).toHaveCount(1);
    await expect(page.locator('bp-store-list .count')).toHaveText('1 resultado');

    // Por nombre: 17 "MOLLERUSSA" y 48 "MOLLERUSSA II".
    await searchAndCount(page, 'MOLLERUSSA');
    await expect(visibleStoreCard(page)).toHaveCount(2);
    await expect(page.locator('bp-store-list .count')).toHaveText('2 resultados');

    // Por ciudad, con acentos normalizados ("MEQUINENÇA" → "mequinenza").
    await searchAndCount(page, 'MEQUINENÇA');
    await expect(visibleStoreCard(page)).toHaveCount(1);

    // Sin resultados: estado vacío con el texto de la consulta.
    await searchAndCount(page, 'zzz');
    await expect(page.locator('bp-store-list .count')).toHaveText('0 resultados');
    await expect(page.locator('bp-store-list .empty')).toHaveText(
      'Sin resultados para «zzz»',
    );

    // Borrar devuelve el catálogo completo (93 tiendas).
    const clear = page.getByRole('button', { name: 'Borrar búsqueda' });
    await clear.click();
    await expect(page.locator('bp-store-list .count')).toHaveText('93 tiendas');
    await expect(visibleStoreCard(page)).toHaveCount(93);
  });

  test('la tarjeta expone un enlace tel real y un enlace de mapa', async ({ page }) => {
    await searchAndCount(page, '28');
    const card = visibleStoreCard(page);
    await expect(card).toHaveCount(1);
    await expect(card.locator('.name')).toHaveText('Borges Blanques');
    await expect(card.locator('a.call')).toHaveAttribute('href', 'tel:973143725');
    await expect(card.locator('a.map')).toHaveAttribute(
      'href',
      /(?:www\.google\.com\/maps|maps\.apple\.com)/,
    );
    await expect(card.locator('a.map')).toHaveAttribute(
      'href',
      /41\.518087(?:%2C|,)0\.867548/,
    );

    // Otra tienda, otra URL: se comprueban hrefs sin navegar.
    await searchAndCount(page, '19');
    await expect(page).toHaveURL(/\/$/);
    await expect(visibleStoreCard(page).locator('a.call')).toHaveAttribute(
      'href',
      'tel:977368220',
    );
  });
});

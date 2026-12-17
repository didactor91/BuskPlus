/**
 * T-027 · RFC FR-D2: Mi Ruta — viajes, paradas, tipos (S V C P RC), carros,
 * hecha, km inicial/final. Includes persistence across a reload (the
 * localStorage adapter).
 *
 * KNOWN APP BUG (reported to parent, not fixed here):
 * apps/web/src/features/route/bp-type-picker.ts, bp-cart-stepper.ts and
 * bp-trip-switcher.ts append a `<style>` element inside their custom
 * element **constructor**, so `document.createElement(tag)` throws
 * "The result must not have children" and the element is left un-upgraded:
 * no type buttons, no cart stepper and no trip chips render anywhere in
 * the built app (same bug class fixed for other components in 0130f8a).
 * The three tests marked `bug` below stay red until those constructors
 * move the style injection to connectedCallback/render.
 */
import { expect, test, type Page } from '@playwright/test';
import { addStops, createTrip, openRoute } from './helpers.js';

const editor = (page: Page) => page.locator('bp-trip-editor:not([hidden])');

const kmField = (page: Page, which: 'start' | 'end') =>
  page.locator(`bp-trip-editor input[data-km="${which}"]`);

test.describe('FR-D2 · Mi Ruta', () => {
  test.beforeEach(async ({ page }) => {
    await openRoute(page, '/ruta', 'Mi Ruta');
  });

  test('crea un viaje y añade paradas con el parser (28 (V) + 19 (T))', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V) + 19 (T)');

    const row28 = editor(page).locator('li.stop[data-store-id="28"]');
    const row19 = editor(page).locator('li.stop[data-store-id="19"]');
    await expect(row28).toHaveCount(1);
    await expect(row19).toHaveCount(1);
    await expect(row28.locator('.stop-name')).toHaveText('Plusfrésc: BORGES BLANQUES');
    await expect(row28.locator('.docks')).toHaveText(/^Muelles: .+/);
    // (T) expande a S+V+C+P: los muelles de la 19 cubren los cuatro tipos.
    await expect(row19.locator('.docks')).toHaveText(/^Muelles: .+/);
    await expect(editor(page).locator('.summary')).toHaveText('Hechas: 0/2 · Carros: 0');
  });

  test('bug: el picker expone los tipos expandidos por parada (S V C P RC)', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V) + 19 (T)');
    const row28 = editor(page).locator('li.stop[data-store-id="28"]');
    const row19 = editor(page).locator('li.stop[data-store-id="19"]');

    await expect(row28.locator('bp-type-picker button[data-value="V"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(row28.locator('bp-type-picker button[data-value="S"]')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    for (const type of ['S', 'V', 'C', 'P']) {
      await expect(row19.locator(`bp-type-picker button[data-value="${type}"]`)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    await expect(row19.locator('bp-type-picker button[data-value="RC"]')).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // Cambiar el tipo de una parada emite el change normalizado.
    const congela = row28.locator('bp-type-picker button[data-value="C"]');
    await congela.click();
    await expect(congela).toHaveAttribute('aria-pressed', 'true');
  });

  test('bug: el stepper de carros suma y el resumen refleja el total', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V)');
    const row28 = editor(page).locator('li.stop[data-store-id="28"]');

    const plus = row28.locator('bp-cart-stepper button[aria-label="Un carro más"]');
    await expect(plus).toHaveCount(1);
    await plus.click();
    await plus.click();
    await plus.click();
    await expect(row28.locator('bp-cart-stepper input[aria-label="Carros"]')).toHaveValue('3');
    await expect(editor(page).locator('.summary')).toHaveText('Hechas: 0/1 · Carros: 3');
  });

  test('marca hecha, registra km inicial/final y persiste tras recargar', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V) + 19 (T)');

    const done28 = editor(page).locator('li.stop[data-store-id="28"] button[data-stop="done"]');
    await done28.click();
    await expect(done28).toHaveAttribute('aria-pressed', 'true');
    await expect(done28).toHaveText('Hecha');

    await kmField(page, 'start').fill('120');
    await kmField(page, 'start').blur();
    await kmField(page, 'end').fill('180');
    await kmField(page, 'end').blur();
    await expect(editor(page).locator('.summary')).toHaveText('Hechas: 1/2 · Carros: 0');

    await page.reload();
    await expect(kmField(page, 'start')).toHaveValue('120');
    await expect(kmField(page, 'end')).toHaveValue('180');
    await expect(
      editor(page).locator('li.stop[data-store-id="28"] button[data-stop="done"]'),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('rechaza km final menor que el inicial con aviso y sin guardar', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V)');
    await kmField(page, 'start').fill('100');
    await kmField(page, 'start').blur();

    await kmField(page, 'end').fill('80');
    await kmField(page, 'end').blur();
    await expect(editor(page).locator('.notice')).toHaveText(
      'El km final no puede ser menor que el km inicial.',
    );
    // El valor no válido no se guarda: tras recargar, el km final sigue vacío.
    await page.reload();
    await expect(kmField(page, 'start')).toHaveValue('100');
    await expect(kmField(page, 'end')).toHaveValue('');
  });

  test('avisa cuando ninguna tienda del texto es reconocida', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '99 (V)');
    await expect(editor(page).locator('.notice')).toHaveText('Ignorado: 99 (id desconocido)');
    await expect(editor(page).locator('li.stop')).toHaveCount(0);
  });

  test('bug: crea y cambia entre viajes con el conmutador de chips', async ({ page }) => {
    await createTrip(page);
    await addStops(page, '28 (V)');
    await createTrip(page); // segundo viaje activo y vacío

    const switcher = page.locator('bp-trip-switcher:not([hidden])');
    await expect(switcher.locator('button.chip')).toHaveCount(2);
    await expect(switcher.locator('button.chip', { hasText: 'Viaje 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(editor(page).locator('li.stop')).toHaveCount(0);

    await switcher.locator('button.chip', { hasText: 'Viaje 1' }).click();
    await expect(editor(page).locator('li.stop[data-store-id="28"]')).toHaveCount(1);
    await expect(switcher.locator('button.chip', { hasText: 'Viaje 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});

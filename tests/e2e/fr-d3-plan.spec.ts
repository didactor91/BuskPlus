/**
 * T-027 · RFC FR-D3: Plan semanal (lunes a sábado, mañana/tarde) y cargar
 * el día en un toque. Save the active Mi Ruta trip as a day/shift template,
 * then load it back into Mi Ruta as a new trip.
 */
import { expect, test, type Page } from '@playwright/test';
import { createTrip, createTripWithStops, openRoute } from './helpers.js';

const DESCRIPTION = '28 (V) + 19 (T)';

const planMessage = (page: Page) => page.locator('bp-plan-home [data-plan-message]');

const selectSlot = async (page: Page, day: string, shift: string): Promise<void> => {
  await page.locator(`bp-plan-week button[data-day="${day}"]`).click();
  await page.locator(`bp-plan-week button[data-shift="${shift}"]`).click();
  await expect(page.locator(`bp-plan-week button[data-day="${day}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator(`bp-plan-week button[data-shift="${shift}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
};

test.describe('FR-D3 · Plan semanal', () => {
  test.beforeEach(async ({ page }) => {
    // Precondition of both flows: an active Mi Ruta trip with two stops.
    await createTripWithStops(page, DESCRIPTION, [
      { storeId: '28', pressedTypes: [], carts: 0 },
      { storeId: '19', pressedTypes: [], carts: 0 },
    ]);
  });

  test('guarda el viaje activo como plantilla de un día y turno', async ({ page }) => {
    await openRoute(page, '/plan', 'Plan');
    await selectSlot(page, '2', 'T'); // Martes · Tarde

    await page.locator('bp-plan-week button[data-act="save"]').click();
    await expect(planMessage(page)).toHaveText('Plantilla guardada para Martes · Tarde.');
    await expect(page.locator('bp-plan-week li[data-plan-entry]')).toHaveCount(1);
    await expect(page.locator('bp-plan-week li[data-plan-entry]').first()).toHaveText(
      '1. Viaje 1',
    );
  });

  test('carga el día planificado en Mi Ruta como viaje nuevo', async ({ page }) => {
    // Save the template first.
    await openRoute(page, '/plan', 'Plan');
    await selectSlot(page, '2', 'T');
    await page.locator('bp-plan-week button[data-act="save"]').click();
    await expect(planMessage(page)).toHaveText('Plantilla guardada para Martes · Tarde.');

    // Make an empty active trip so "load" must create a brand new one.
    await openRoute(page, '/ruta', 'Mi Ruta');
    await createTrip(page);

    // Load the planned day back into Mi Ruta in one tap.
    await openRoute(page, '/plan', 'Plan');
    await page.locator('bp-plan-week button[data-act="load"]').click();
    await expect(planMessage(page)).toHaveText(
      'Cargados 1 viajes de Martes · Tarde en Mi Ruta.',
    );

    await openRoute(page, '/ruta', 'Mi Ruta');
    const editor = page.locator('bp-trip-editor:not([hidden])');
    await expect(editor.locator('li.stop[data-store-id="28"]')).toHaveCount(1);
    await expect(editor.locator('li.stop[data-store-id="19"]')).toHaveCount(1);
    await expect(editor.locator('.summary')).toHaveText('Hechas: 0/2 · Carros: 0');
    await expect(
      editor.locator('li.stop[data-store-id="19"] button[data-stop="done"]'),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  test('avisa cuando no hay viajes planificados en el hueco consultado', async ({ page }) => {
    // Los huecos del plan arrancan vacíos: cargar un día sin plantillas
    // solo emite el aviso, sin tocar Mi Ruta.
    await openRoute(page, '/plan', 'Plan');
    await selectSlot(page, '6', 'M'); // Sábado · Mañana: sin plantillas
    await page.locator('bp-plan-week button[data-act="load"]').click();
    await expect(planMessage(page)).toHaveText(
      'Sin viajes planificados para Sábado · Mañana.',
    );
  });
});

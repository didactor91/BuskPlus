/**
 * T-027 · RFC FR-D5: Guardadas — guardar, exportar JSON (descarga) e
 * importar la copia de vuelta (upload), ida y vuelta.
 */
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createTripWithStops, openRoute } from './helpers.js';

const DESCRIPTION = '28 (V) + 19 (T)';

const libraryMessage = (page: Page) => page.locator('bp-library-home [data-library-message]');

test.describe('FR-D5 · Guardadas', () => {
  test.beforeEach(async ({ page }) => {
    await createTripWithStops(page, DESCRIPTION, [
      { storeId: '28', pressedTypes: [], carts: 0 },
      { storeId: '19', pressedTypes: [], carts: 0 },
    ]);
  });

  test('guarda Mi Ruta y la lista como guardada', async ({ page }) => {
    await openRoute(page, '/guardadas', 'Guardadas');
    await page.locator('bp-library button[data-act="save-route"]').click();
    await expect(libraryMessage(page)).toHaveText(/^Guardada «Mi Ruta · .+»\.$/);
    const item = page.locator('bp-library li[data-lib-item]');
    await expect(item).toHaveCount(1);
    await expect(item.locator('.name')).toHaveText(/^Mi Ruta · /);
    await expect(item).toContainText('Ruta');
  });

  test('exporta la copia completa como descarga JSON', async ({ page }) => {
    await openRoute(page, '/guardadas', 'Guardadas');
    await page.locator('bp-library button[data-act="save-route"]').click();
    await expect(libraryMessage(page)).toContainText('Guardada');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('bp-library button[data-act="export-backup"]').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^buskplu-copia-\d{4}-\d{2}-\d{2}\.json$/);
    const target = join(tmpdir(), `buskplu-e2e-export-${Date.now()}.json`);
    await download.saveAs(target);
    const content = await fs.readFile(target, 'utf8');
    const parsed: unknown = JSON.parse(content);
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();
    const record = parsed as Record<string, unknown>;
    expect(record['app']).toBe('buskplu');
    const state = record['state'] as Record<string, unknown> | undefined;
    expect(Array.isArray(state?.['trips'])).toBe(true);
    expect(state?.['trips']).toHaveLength(1);
    await expect(libraryMessage(page)).toHaveText(/^Archivo «buskplu-copia-.+» generado\.$/);
  });

  test('importa la copia exportada y restaura el estado (ida y vuelta)', async ({ page }) => {
    await openRoute(page, '/guardadas', 'Guardadas');
    await page.locator('bp-library button[data-act="save-route"]').click();
    await expect(libraryMessage(page)).toContainText('Guardada');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('bp-library button[data-act="export-backup"]').click(),
    ]);
    const backupPath = join(tmpdir(), `buskplu-e2e-roundtrip-${Date.now()}.json`);
    await download.saveAs(backupPath);

    const fileInput = page.locator('bp-library input[data-role="import-file"]');
    await fileInput.setInputFiles({
      name: 'buskplu-copia.json',
      mimeType: 'application/json',
      buffer: await fs.readFile(backupPath),
    });
    await page.locator('bp-library button[data-act="import"]').click();
    await expect(libraryMessage(page)).toHaveText(
      'Copia restaurada: 1 viajes · 2 paradas · 1 guardadas.',
    );

    // La ruta restaurada vuelve a estar disponible en Mi Ruta.
    await openRoute(page, '/ruta', 'Mi Ruta');
    const editor = page.locator('bp-trip-editor:not([hidden])');
    await expect(editor.locator('li.stop[data-store-id="28"]')).toHaveCount(1);
    await expect(editor.locator('li.stop[data-store-id="19"]')).toHaveCount(1);
  });

  test('importa un archivo no válido con aviso y sin corromper el estado', async ({ page }) => {
    await openRoute(page, '/guardadas', 'Guardadas');
    await page.locator('bp-library button[data-act="save-route"]').click();
    await expect(libraryMessage(page)).toContainText('Guardada');

    const fileInput = page.locator('bp-library input[data-role="import-file"]');
    await fileInput.setInputFiles({
      name: 'no-es-buskplu.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"otra":"cosa"}'),
    });
    await page.locator('bp-library button[data-act="import"]').click();
    await expect(libraryMessage(page)).toHaveText(
      'Archivo no válido: no es una copia de BuskPlu.',
    );
    await expect(page.locator('bp-library li[data-lib-item]')).toHaveCount(1);
  });
});

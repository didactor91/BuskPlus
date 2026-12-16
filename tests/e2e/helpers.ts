/**
 * T-027 shared helpers for the E2E specs of RFC FR-D1..FR-D5.
 * Deterministic only: every wait is an expect/locator poll, never a sleep.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export interface StopSpec {
  readonly storeId: string;
  /** Types to assert as pressed after the parser adds the stop. */
  readonly pressedTypes: readonly string[];
  /** Carts to enter with the stepper (clicks on "Un carro más"). */
  readonly carts: number;
}

const viewHeading = (page: Page, name: string): Locator =>
  page.getByRole('heading', { name, exact: true });

/** Navigate to a tab route and wait until its lazy view is mounted. */
export const openRoute = async (page: Page, path: string, heading: string): Promise<void> => {
  await page.goto(path);
  await expect(viewHeading(page, heading)).toBeVisible();
};

/** Click "Nuevo viaje" and wait for the empty editor. */
export const createTrip = async (page: Page): Promise<void> => {
  await page.locator('bp-route-home button[data-route="create"]').click();
  await expect(page.locator('bp-trip-editor:not([hidden]) .summary')).toHaveText(
    'Hechas: 0/0 · Carros: 0',
  );
};

/** Add stops through the trip description parser (e.g. "28 (V) + 19 (T)"). */
export const addStops = async (page: Page, description: string): Promise<void> => {
  const input = page.locator('bp-trip-editor input[data-add="stores"]');
  await input.fill(description);
  // Enter submits the form (the editor listens to `submit` and preventDefault
  // it); keyboard submission avoids the mobile-viewport pointer interception
  // that a mouse click on the submit button can hit right after focusing.
  await input.press('Enter');
};

/** Enter carts for one stop with the stepper buttons. */
export const setCarts = async (page: Page, storeId: string, carts: number): Promise<void> => {
  const row = page.locator(`bp-trip-editor li.stop[data-store-id="${storeId}"]`);
  const plus = row.locator('bp-cart-stepper button[aria-label="Un carro más"]');
  for (let index = 0; index < carts; index += 1) {
    await plus.click();
  }
  const field = row.locator('bp-cart-stepper input[aria-label="Carros"]');
  await expect(field).toHaveValue(String(carts));
};

/**
 * Build one trip with the given parsed stops and carts (RFC FR-D2 setup for
 * the Plan/Carga/Guardadas flows). Returns nothing; the trip is active.
 */
export const createTripWithStops = async (
  page: Page,
  description: string,
  stops: readonly StopSpec[],
): Promise<void> => {
  await openRoute(page, '/ruta', 'Mi Ruta');
  await createTrip(page);
  await addStops(page, description);
  const editor = page.locator('bp-trip-editor:not([hidden])');
  for (const stop of stops) {
    const row = editor.locator(`li.stop[data-store-id="${stop.storeId}"]`);
    await expect(row).toHaveCount(1);
    for (const type of stop.pressedTypes) {
      await expect(row.locator(`bp-type-picker button[data-value="${type}"]`)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    if (stop.carts > 0) await setCarts(page, stop.storeId, stop.carts);
  }
  await expect(editor.locator('li.stop')).toHaveCount(stops.length);
};

/** The store card currently shown for a search result (hosts are [hidden]). */
export const visibleStoreCard = (page: Page): Locator =>
  page.locator('bp-store-card:not([hidden])');

/**
 * T-026: axe-core audit (WCAG 2.2 AA) of the built web app served by
 * `vite preview`. Covers every route exposed by the `bp-app` shell and
 * fails on serious/critical violations (TDD §10, AGENTS: WCAG 2.2 AA).
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

interface Route {
  readonly name: string;
  readonly path: string;
}

// Routes declared in apps/web/src/app/bp-app.ts (read-only; the landing
// work in T-230 may move `/` to a landing view — rerun after that lands).
const ROUTES: readonly Route[] = [
  { name: 'Tiendas', path: '/' },
  { name: 'Mi Ruta', path: '/ruta' },
  { name: 'Plan', path: '/plan' },
  { name: 'Guardadas', path: '/guardadas' },
  { name: 'Carga', path: '/carga' },
  { name: 'Landing', path: '/bienvenida' },
];

// AGENTS.md targets WCAG 2.2 AA.
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;

const SERIOUS_IMPACTS: ReadonlySet<string> = new Set(['serious', 'critical']);

for (const route of ROUTES) {
  test(`axe: sin violaciones serias o críticas en ${route.name} (${route.path})`, async ({
    page,
  }) => {
    await page.goto(route.path, { waitUntil: 'load' });

    // The shell mounts the lazy view into main .bp-outlet asynchronously.
    await expect
      .poll(
        () => page.evaluate(() => document.querySelector('main .bp-outlet')?.children.length ?? 0),
        {
          timeout: 10_000,
        },
      )
      .toBeGreaterThan(0);
    await page.waitForTimeout(300);

    const results = await new AxeBuilder({ page }).withTags([...AXE_TAGS]).analyze();

    const serious = results.violations.filter(
      (violation) => violation.impact !== null && SERIOUS_IMPACTS.has(violation.impact),
    );
    const summary = serious
      .map(
        (violation) => `${violation.id} (${violation.impact}): ${violation.nodes.length} nodo(s)`,
      )
      .join('; ');

    expect(serious, `Ruta ${route.path}: ${summary}`).toEqual([]);
  });
}

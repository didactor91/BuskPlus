// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import './bp-app.js';
import type { BpApp } from './bp-app.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeApp(initial?: string): BpApp {
  history.replaceState(null, '', initial ?? '/');
  const el = document.createElement('bp-app') as BpApp;
  document.body.append(el);
  apps.push(el);
  return el;
}

function isValidRoot(app: BpApp): ShadowRoot {
  const tabs = app.querySelector('bp-tabs');
  const root = tabs?.shadowRoot;
  if (!root) throw new Error('missing bp-tabs shadow root');
  return root;
}

function tabsEl(app: BpApp): HTMLElement {
  const tabs = app.querySelector<HTMLElement>('bp-tabs');
  if (!tabs) throw new Error('missing bp-tabs');
  return tabs;
}

function tabCount(app: BpApp): number {
  return isValidRoot(app).querySelectorAll('[role="tab"]').length;
}

function selectedTabLabel(app: BpApp): string | null {
  const button = isValidRoot(app).querySelector<HTMLElement>(
    '[role="tab"][aria-selected="true"]',
  );
  return button?.textContent ?? null;
}

const apps: BpApp[] = [];

afterEach(async () => {
  for (const el of apps.splice(0)) el.remove();
  history.replaceState(null, '', '/');
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
});

async function mountView(app: BpApp, tag: string): Promise<void> {
  const outlet = app.querySelector('.bp-outlet');
  if (!outlet) throw new Error('missing outlet');
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (outlet.querySelector(tag)) return;
    await settled();
  }
  throw new Error(`view not mounted: ${tag}`);
}

describe('bp-app', () => {
  it('renders the skip link first with the accessible label', () => {
    const app = makeApp();
    const skip = app.querySelector('a.bp-skip');
    expect(skip).not.toBeNull();
    expect(skip?.textContent).toBe('Saltar al contenido');
    expect(skip?.getAttribute('href')).toContain('#bp-main');
  });

  it('has a main landmark that the skip link targets', () => {
    const app = makeApp();
    const main = app.querySelector('main#bp-main');
    expect(main).not.toBeNull();
    expect(main?.getAttribute('tabindex')).toBe('-1');
  });

  it('exposes tabs with roles, not color only', async () => {
    const app = makeApp();
    await settled();
    expect(isValidRoot(app).querySelector('[role="tablist"]')).not.toBeNull();
    expect(tabCount(app)).toBe(5);
    expect(selectedTabLabel(app)).toBe('Tiendas');
    const button = isValidRoot(app).querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    );
    expect(button?.getAttribute('tabindex')).toBe('0');
  });

  it('mounts the tiendas view in the outlet on start', async () => {
    const app = makeApp();
    await mountView(app, 'bp-tiendas-view');
    expect(app.querySelector('.bp-outlet')?.querySelector('h2')?.textContent).toBe('Tiendas');
    expect(document.title).toBe('Tiendas · BuskPlu');
  });

  it('navigates the outlet when a tab fires change', async () => {
    const app = makeApp();
    await mountView(app, 'bp-tiendas-view');
    tabsEl(app).dispatchEvent(
      new CustomEvent('change', { detail: { value: 'ruta', index: 1 }, bubbles: true }),
    );
    await mountView(app, 'bp-ruta-view');
    expect(document.title).toBe('Mi Ruta · BuskPlu');
  });

  it('keeps the tab selection in sync with browser back navigation', async () => {
    const app = makeApp();
    await mountView(app, 'bp-tiendas-view');
    tabsEl(app).dispatchEvent(
      new CustomEvent('change', { detail: { value: 'plan', index: 2 }, bubbles: true }),
    );
    await mountView(app, 'bp-plan-view');
    history.back();
    await mountView(app, 'bp-tiendas-view');
    await settled();
    expect(selectedTabLabel(app)).toBe('Tiendas');
  });
});

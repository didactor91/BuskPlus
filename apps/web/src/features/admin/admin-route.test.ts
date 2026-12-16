// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import '../../app/bp-app.js';
import type { BpApp } from '../../app/bp-app.js';

let app: BpApp | null = null;

function makeApp(initial: string): BpApp {
  history.replaceState(null, '', initial);
  app = document.createElement('bp-app') as BpApp;
  document.body.append(app);
  return app;
}

async function mountView(el: BpApp, tag: string): Promise<void> {
  const outlet = el.querySelector('.bp-outlet');
  if (!outlet) throw new Error('missing outlet');
  for (let i = 0; i < 200; i += 1) {
    if (outlet.querySelector(tag)) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
  }
  throw new Error(`view not mounted: ${tag}`);
}

afterEach(() => {
  app?.remove();
  app = null;
});

describe('admin route in the shell (T-210)', () => {
  it('mounts the admin view at /admin with its own title', async () => {
    const el = makeApp('/admin');
    await mountView(el, 'bp-admin-view');
    const heading = el.querySelector('.bp-outlet h2');
    expect(heading?.textContent).toBe('Admin');
    expect(heading?.hasAttribute('data-focus')).toBe(true);
    expect(document.title).toBe('Admin · BuskPlu');
  });

  it('keeps the shell tabs unchanged and adds a visible entry link', () => {
    const el = makeApp('/admin');
    const tabs = el.querySelector('bp-tabs');
    expect(tabs?.shadowRoot?.querySelectorAll('[role="tab"]').length).toBe(5);
    const link = el.querySelector<HTMLAnchorElement>('a.bp-admin-link');
    expect(link?.getAttribute('href')).toBe('/admin');
    expect(link?.textContent).toBe('Admin');
    expect(link?.dataset.route).toBe('');
  });
});

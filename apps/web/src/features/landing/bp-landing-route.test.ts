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
  // Deadline-based wait: 200 × 10 ms so a heavily loaded parallel suite
  // (dynamic chunk imports) cannot flake on a fixed tick budget.
  for (let i = 0; i < 200; i += 1) {
    if (outlet.querySelector(tag)) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`view not mounted: ${tag}`);
}

afterEach(() => {
  app?.remove();
  app = null;
});

describe('landing route in the shell (T-230)', () => {
  it('mounts the landing view at /bienvenida with its own title', async () => {
    const el = makeApp('/bienvenida');
    await mountView(el, 'bp-landing-view');
    const heading = el.querySelector('.bp-outlet h2');
    expect(heading?.textContent).toBe('Bienvenida');
    expect(heading?.hasAttribute('data-focus')).toBe(true);
    expect(document.title).toBe('Bienvenida · BuskPlu');
  });

  it('keeps the shell tabs unchanged and adds a visible entry point', async () => {
    const el = makeApp('/bienvenida');
    const tabs = el.querySelector('bp-tabs');
    expect(tabs?.shadowRoot?.querySelectorAll('[role="tab"]').length).toBe(5);
    const link = el.querySelector<HTMLAnchorElement>('a.bp-landing-link');
    expect(link?.getAttribute('href')).toBe('/bienvenida');
    expect(link?.textContent).toBe('Info');
  });

  it('navigates from the landing CTA back to the app without a reload', async () => {
    const el = makeApp('/bienvenida');
    await mountView(el, 'bp-landing-view');
    const cta = el.querySelector<HTMLAnchorElement>('bp-landing a.cta');
    expect(cta).not.toBeNull();
    cta?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await mountView(el, 'bp-tiendas-view');
    expect(document.title).toBe('Tiendas · BuskPlu');
  });

  it('keeps the heading hierarchy h2 then h3 in the mounted view', async () => {
    const el = makeApp('/bienvenida');
    await mountView(el, 'bp-landing-view');
    const headings = [...el.querySelectorAll('.bp-outlet :is(h1, h2, h3, h4, h5, h6)')];
    expect(headings[0]?.tagName).toBe('H2');
    expect(headings.slice(1).every((heading) => heading.tagName === 'H3')).toBe(true);
  });
});

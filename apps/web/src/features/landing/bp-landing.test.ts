// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-landing.js';
import type { BpLanding } from './bp-landing.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeLanding(): BpLanding {
  const el = document.createElement('bp-landing') as BpLanding;
  document.body.append(el);
  return el;
}

describe('bp-landing (T-230, FR-P1)', () => {
  it('presents what BuskPlu is in Spanish', async () => {
    const el = makeLanding();
    await settled();
    const text = el.textContent ?? '';
    expect(text).toContain('conductores de camión');
    expect(text).toContain('PlusFresc');
  });

  it('lists the four main capabilities', async () => {
    const el = makeLanding();
    await settled();
    const items = [...el.querySelectorAll('.caps li')];
    expect(items.length).toBe(4);
    const text = items.map((item) => item.textContent ?? '').join(' ');
    expect(text).toContain('Buscador de tiendas');
    expect(text).toContain('Mi Ruta');
    expect(text).toContain('Plan semanal');
    expect(text).toContain('Carga');
  });

  it('renders the call to action to open the app', async () => {
    const el = makeLanding();
    await settled();
    const cta = el.querySelector<HTMLAnchorElement>('a.cta');
    expect(cta).not.toBeNull();
    expect(cta?.getAttribute('href')).toBe('/');
    expect(cta?.hasAttribute('data-route')).toBe(true);
    expect(cta?.textContent).toBe('Abrir la aplicación');
    expect(el.querySelector('style')?.textContent).toContain('min-height: 44px');
  });

  it('notes the public shop data source', async () => {
    const el = makeLanding();
    await settled();
    const note = el.querySelector('.source');
    expect(note?.textContent).toContain('plusfresc.cat');
    const link = el.querySelector<HTMLAnchorElement>('.source a');
    expect(link?.getAttribute('href')).toBe('https://www.plusfresc.cat/');
    expect(link?.getAttribute('rel')).toContain('noopener');
  });

  it('uses only h3 section headings so no level is skipped under the view h2', async () => {
    const el = makeLanding();
    await settled();
    const headings = [...el.querySelectorAll('h1, h2, h3, h4, h5, h6')];
    expect(headings.length).toBeGreaterThanOrEqual(3);
    for (const heading of headings) {
      expect(heading.tagName).toBe('H3');
    }
  });

  it('exposes each content section as a named region landmark', async () => {
    const el = makeLanding();
    await settled();
    const sections = [...el.querySelectorAll('section')];
    expect(sections.length).toBeGreaterThanOrEqual(2);
    for (const section of sections) {
      expect(section.getAttribute('role')).toBe('region');
      const labelledBy = section.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(section.querySelector(`h3#${labelledBy}`)).not.toBeNull();
    }
  });
});

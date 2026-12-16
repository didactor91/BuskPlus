// @vitest-environment happy-dom
/**
 * bp-dock-map tests (T-024): platform layout as an accessible SVG with the
 * dock positions, visit numbers and the order as visible text.
 */
import { describe, expect, it } from 'vitest';
import './bp-dock-map.js';
import type { BpDockMap } from './bp-dock-map.js';
import { DEFAULT_FACILITY } from './load-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeMap(): BpDockMap {
  const el = document.createElement('bp-dock-map') as BpDockMap;
  document.body.append(el);
  return el;
}

function svg(map: BpDockMap): SVGElement {
  const node = map.querySelector('svg[role="img"]');
  if (!node) throw new Error('missing svg[role="img"]');
  return node as SVGElement;
}

function badges(map: BpDockMap): string[] {
  return [...svg(map).querySelectorAll('text.badge')].map((node) => node.textContent ?? '');
}

describe('bp-dock-map', () => {
  it('renders the facility layout with role=img and alternative text', async () => {
    const map = makeMap();
    map.facility = DEFAULT_FACILITY;
    map.order = ['D', 'F'];
    await settled();
    const label = svg(map).getAttribute('aria-label') ?? '';
    expect(label).toContain('Plano de la plataforma supsa');
    expect(label).toContain('D (Descarga) a 0 m');
    expect(label).toContain('F (Carne) a 430 m');
    expect(label).toContain('entrada a 160 m');
    expect(label).toContain('Orden de visita: D → F');
  });

  it('shows the visit order as visible text, not color only', async () => {
    const map = makeMap();
    map.facility = DEFAULT_FACILITY;
    map.order = ['D', 'E', 'C', 'A', 'F', 'B', 'G'];
    await settled();
    expect(map.textContent).toContain('Orden: D → E → C → A → F → B → G');
  });

  it('numbers the visited docks by position and dashes the rest', async () => {
    const map = makeMap();
    map.facility = DEFAULT_FACILITY;
    map.order = ['D', 'F'];
    await settled();
    // Docks sorted by position: D 0, E 25, C 40, G 85, B 90, A 230, F 430.
    expect(badges(map)).toEqual(['1', '–', '–', '–', '–', '–', '2']);
  });

  it('uses the reference facility by default', async () => {
    const map = makeMap();
    map.order = ['C', 'F'];
    await settled();
    expect(svg(map).getAttribute('aria-label')).toContain('Plano de la plataforma supsa');
  });

  it('ignores malformed facility and order input instead of throwing', async () => {
    const map = makeMap();
    map.facility = 'nope';
    map.order = 'D';
    await settled();
    expect(svg(map).getAttribute('aria-label')).toContain('Plano de la plataforma supsa');
    expect(map.textContent).toContain('Orden: —');
  });

  it('keeps dock letters and visit numbers at 12px or larger', async () => {
    const map = makeMap();
    map.facility = DEFAULT_FACILITY;
    map.order = ['D'];
    await settled();
    const style = svg(map).querySelector('style');
    expect(style?.textContent ?? '').toContain('12px');
  });
});

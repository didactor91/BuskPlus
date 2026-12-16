// @vitest-environment happy-dom
/**
 * bp-truck-view tests (T-024): the truck seen from above as an accessible SVG
 * (role="img" + alternative text), cart labels, blocked markers and captions.
 */
import { describe, expect, it } from 'vitest';
import './bp-truck-view.js';
import type { Cart } from '@buskplu/domain';
import type { BpTruckView } from './bp-truck-view.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const cart = (stop: number, storeId: string, dock: Cart['dock'], blocked = false): Cart => ({
  stop,
  storeId,
  dock,
  blocked,
});

function makeView(): BpTruckView {
  const el = document.createElement('bp-truck-view') as BpTruckView;
  document.body.append(el);
  return el;
}

function svg(view: BpTruckView): SVGElement {
  const node = view.querySelector('svg[role="img"]');
  if (!node) throw new Error('missing svg[role="img"]');
  return node as SVGElement;
}

describe('bp-truck-view', () => {
  it('renders an SVG with role=img and alternative text describing the columns', async () => {
    const view = makeView();
    view.columns = [[cart(3, '31', 'A'), cart(2, '28', 'E')], [cart(1, '19', 'F')], []];
    await settled();
    expect(svg(view).getAttribute('aria-label')).toBe(
      'Camión visto desde arriba: columna 1, 2 carros; columna 2, 1 carro; columna 3 vacía.',
    );
  });

  it('labels every cart with its store number and dock letter', async () => {
    const view = makeView();
    view.columns = [[cart(1, '28', 'E')], [cart(2, '31', 'F')], [cart(3, '19', 'C')]];
    await settled();
    const texts = [...svg(view).querySelectorAll('text')].map((node) => node.textContent ?? '');
    expect(texts.some((text) => text.includes('28'))).toBe(true);
    expect(texts.some((text) => text.includes('E'))).toBe(true);
    expect(texts.some((text) => text.includes('31'))).toBe(true);
    expect(texts.some((text) => text.includes('F'))).toBe(true);
    expect(texts.some((text) => text.includes('19'))).toBe(true);
    expect(texts.some((text) => text.includes('C'))).toBe(true);
  });

  it('marks blocked carts with an icon and explains it in visible text', async () => {
    const view = makeView();
    view.columns = [[cart(2, '28', 'E', true)], [], []];
    await settled();
    const texts = [...svg(view).querySelectorAll('text')].map((node) => node.textContent ?? '');
    expect(texts.some((text) => text.includes('⚠'))).toBe(true);
    expect(view.textContent).toContain('bloquea a otra tienda');
  });

  it('shows the empty state without carts', async () => {
    const view = makeView();
    view.columns = [[], [], []];
    await settled();
    expect(view.textContent).toContain('Sin carros cargados');
    expect(svg(view).getAttribute('aria-label')).toContain('columna 1 vacía');
  });

  it('updates the view when the columns change', async () => {
    const view = makeView();
    view.columns = [[cart(1, '28', 'E')], [], []];
    await settled();
    expect(svg(view).getAttribute('aria-label')).toContain('columna 1, 1 carro');
    view.columns = [[], [], [cart(1, '28', 'E'), cart(1, '19', 'F')]];
    await settled();
    expect(svg(view).getAttribute('aria-label')).toContain('columna 3, 2 carros');
  });

  it('ignores malformed columns input instead of throwing', async () => {
    const view = makeView();
    view.columns = 'nope';
    await settled();
    expect(view.textContent).toContain('Sin carros cargados');
  });

  it('keeps the cabin and rear-door captions with the legend', async () => {
    const view = makeView();
    view.columns = [[cart(1, '28', 'E')], [], []];
    await settled();
    expect(view.textContent).toContain('Cabina: se carga primero');
    expect(view.textContent).toContain('Puerta trasera: sale primero');
    expect(view.textContent).toContain('Número = tienda · letra = muelle');
  });

  it('keeps SVG text at 12px or larger', async () => {
    const view = makeView();
    view.columns = [[cart(1, '28', 'E')], [], []];
    await settled();
    const style = svg(view).querySelector('style');
    expect(style?.textContent ?? '').toContain('12px');
  });
});

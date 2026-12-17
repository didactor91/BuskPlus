/**
 * bp-truck-view: truck seen from above (TDD §5.2, RFC FR-D4).
 * Input: `columns` property (domain `Cart[][]`, 3 columns, deepest cart
 * first). Presentation is an SVG with `role="img"` whose alternative text
 * describes the columns and cart counts; every cart is labelled with its
 * store number and dock letter, and blocked carts carry ⚠ explained in the
 * visible legend — meaning is never color only. Light DOM, styles
 * namespaced by tag.
 */
import type { Cart } from '@buskplu/domain';
import { BaseElement } from '../../core/base-element.js';
import { describeColumns, parseColumns, storeLabel } from './load-model.js';

const TAG = 'bp-truck-view';
const SVG_NS = 'http://www.w3.org/2000/svg';

const STYLE = `
bp-truck-view { display: block; }
bp-truck-view .captions { display: grid; gap: 2px; color: var(--muted); font-size: 0.75rem; }
bp-truck-view svg { width: 100%; height: auto; max-width: 20rem; display: block; }
bp-truck-view .legend { margin: 6px 0 0; color: var(--muted); font-size: 0.75rem; }
bp-truck-view .none { margin: 6px 0 0; color: var(--muted); font-size: 0.875rem; }
`;

const COLUMN_WIDTH = 90;
const COLUMN_GAP = 14;
const PADDING = 20;
const CART_BLOCK = 46;
const CABIN_HEIGHT = 46;
const VIEW_WIDTH = PADDING * 2 + COLUMN_WIDTH * 3 + COLUMN_GAP * 2;

/** Creates an SVG element of the SVG namespace. */
const svgEl = (name: string): SVGElement => document.createElementNS(SVG_NS, name) as SVGElement;

/** Creates an SVG text node anchored at (x, y) with a class. */
const svgText = (x: number, y: number, text: string, className: string): SVGTextElement => {
  const node = document.createElementNS(SVG_NS, 'text') as SVGTextElement;
  node.setAttribute('x', String(x));
  node.setAttribute('y', String(y));
  node.setAttribute('text-anchor', 'middle');
  node.setAttribute('class', className);
  node.textContent = text;
  return node;
};

export class BpTruckView extends BaseElement {
  #columns: Cart[][] | null = null;

  static get is(): string {
    return TAG;
  }

  /** Validation boundary for the `columns` property input. */
  set columns(value: unknown) {
    this.#columns = parseColumns(value);
    this.requestRender();
  }

  get columns(): Cart[][] | null {
    return this.#columns;
  }

  override render(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    for (const node of [...this.childNodes]) {
      if (node instanceof HTMLStyleElement) continue;
      node.remove();
    }
    const columns = this.#columns ?? [];
    const deepest = columns.reduce((max, column) => Math.max(max, column.length), 0);
    const height = CABIN_HEIGHT + deepest * CART_BLOCK + 24;

    const svg = svgEl('svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('viewBox', `0 0 ${VIEW_WIDTH} ${height}`);
    svg.setAttribute('aria-label', describeColumns(columns));
    const svgStyle = svgEl('style');
    svgStyle.textContent = `
      .cabin { fill: var(--accent-soft); stroke: var(--accent-text); }
      .cabin-label { font-size: 12px; font-weight: 600; fill: var(--accent-text); }
      .cart { fill: var(--surface); stroke: var(--line); }
      .cart.blocked { stroke: var(--danger); stroke-dasharray: 4 3; }
      .cart-label { font-size: 14px; font-weight: 700; fill: currentColor; }
      .cart-dock { font-size: 12px; fill: var(--muted); }
      .empty-label { font-size: 12px; fill: var(--muted); }
    `;
    svg.append(svgStyle);

    const cabin = svgEl('rect');
    cabin.setAttribute('x', String(PADDING));
    cabin.setAttribute('y', '0');
    cabin.setAttribute('width', String(VIEW_WIDTH - PADDING * 2));
    cabin.setAttribute('height', '34');
    cabin.setAttribute('rx', '8');
    cabin.setAttribute('class', 'cabin');
    svg.append(cabin, svgText(VIEW_WIDTH / 2, 22, 'CABINA', 'cabin-label'));

    columns.forEach((column, index) => {
      const x = PADDING + index * (COLUMN_WIDTH + COLUMN_GAP);
      if (column.length === 0) {
        svg.append(svgText(x + COLUMN_WIDTH / 2, CABIN_HEIGHT + 40, 'vacía', 'empty-label'));
        return;
      }
      column.forEach((cart, position) => {
        const y = CABIN_HEIGHT + position * CART_BLOCK;
        const rect = svgEl('rect');
        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', String(COLUMN_WIDTH));
        rect.setAttribute('height', String(CART_BLOCK - 4));
        rect.setAttribute('rx', '8');
        rect.setAttribute('class', cart.blocked ? 'cart blocked' : 'cart');
        const centerX = x + COLUMN_WIDTH / 2;
        svg.append(
          rect,
          svgText(
            centerX,
            y + 18,
            `${cart.blocked ? '⚠ ' : ''}${storeLabel(cart.storeId)}`,
            'cart-label',
          ),
          svgText(centerX, y + 34, cart.dock, 'cart-dock'),
        );
      });
    });

    const captions = document.createElement('p');
    captions.className = 'captions';
    const top = document.createElement('span');
    top.textContent = '▲ Cabina: se carga primero';
    const bottom = document.createElement('span');
    bottom.textContent = '▼ Puerta trasera: sale primero';
    captions.append(top, bottom);

    const legend = document.createElement('p');
    legend.className = 'legend';
    legend.textContent = 'Número = tienda · letra = muelle · ⚠ = bloquea a otra tienda.';

    this.append(captions, svg, legend);

    if (columns.every((column) => column.length === 0)) {
      const none = document.createElement('p');
      none.className = 'none';
      none.textContent = 'Sin carros cargados.';
      this.append(none);
    }
  }
}

customElements.define(TAG, BpTruckView);

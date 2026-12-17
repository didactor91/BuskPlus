/**
 * bp-dock-map: platform layout (TDD §5.2, RFC FR-D4 / FR-A2).
 * Inputs: `facility` property (domain `Facility`) and `order` property (dock
 * visit order). Draws the docks along their path as an SVG with `role="img"`
 * whose alternative text lists every dock position and the visit order;
 * visited docks carry their visit number and the rest a dash, plus the order
 * as visible text — meaning is never color only. Light DOM, styles
 * namespaced by tag.
 */
import type { DockCode, Facility } from '@buskplu/domain';
import { BaseElement } from '../../core/base-element.js';
import {
  DEFAULT_FACILITY,
  describeFacilityMap,
  dockName,
  parseFacility,
  parseOrder,
} from './load-model.js';

const TAG = 'bp-dock-map';
const SVG_NS = 'http://www.w3.org/2000/svg';

const STYLE = `
bp-dock-map { display: block; }
bp-dock-map svg { width: 100%; height: auto; max-width: 38rem; display: block; }
bp-dock-map .order { margin: 6px 0 0; color: var(--muted); font-size: 0.875rem; }
`;

const MAP_WIDTH = 760;
const MARGIN = 30;
const LINE_Y = 48;

/** Creates an SVG element of the SVG namespace. */
const svgEl = (name: string): SVGElement =>
  document.createElementNS(SVG_NS, name) as SVGElement;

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

export class BpDockMap extends BaseElement {
  #facility: Facility = DEFAULT_FACILITY;
  #order: DockCode[] = [];

  static get is(): string {
    return TAG;
  }

  /** Validation boundary for the `facility` property input. */
  set facility(value: unknown) {
    const parsed = parseFacility(value);
    if (parsed === null) return;
    this.#facility = parsed;
    this.requestRender();
  }

  get facility(): Facility {
    return this.#facility;
  }

  /** Validation boundary for the `order` property input. */
  set order(value: unknown) {
    this.#order = parseOrder(value) ?? [];
    this.requestRender();
  }

  get order(): DockCode[] {
    return this.#order;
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

    const facility = this.#facility;
    const order = this.#order;
    const maxPosition = Math.max(facility.entry, ...Object.values(facility.docks));
    const scale = (position: number): number =>
      MARGIN + (position / maxPosition) * (MAP_WIDTH - MARGIN * 2);

    const svg = svgEl('svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('viewBox', `0 0 ${MAP_WIDTH} 110`);
    svg.setAttribute('aria-label', describeFacilityMap(facility, order));
    const svgStyle = svgEl('style');
    svgStyle.textContent = `
      .path { stroke: var(--line); stroke-width: 3; }
      .dock { font-size: 14px; font-weight: 700; fill: currentColor; }
      .dock-name { font-size: 12px; fill: var(--muted); }
      .badge-ring { fill: var(--surface); stroke: var(--line); }
      .badge { font-size: 12px; font-weight: 700; fill: currentColor; }
      .entry-label { font-size: 12px; font-weight: 600; fill: var(--muted); }
      .entry-tick { fill: var(--accent-soft); stroke: var(--accent-text); }
    `;
    svg.append(svgStyle);

    const path = svgEl('line');
    path.setAttribute('x1', String(MARGIN));
    path.setAttribute('y1', String(LINE_Y));
    path.setAttribute('x2', String(MAP_WIDTH - MARGIN));
    path.setAttribute('y2', String(LINE_Y));
    path.setAttribute('class', 'path');
    svg.append(path);

    const entryTick = svgEl('rect');
    entryTick.setAttribute('x', String(scale(facility.entry) - 8));
    entryTick.setAttribute('y', String(LINE_Y - 8));
    entryTick.setAttribute('width', '16');
    entryTick.setAttribute('height', '16');
    entryTick.setAttribute('rx', '4');
    entryTick.setAttribute('class', 'entry-tick');
    svg.append(
      entryTick,
      svgText(scale(facility.entry), LINE_Y - 14, 'Entrada', 'entry-label'),
      svgText(scale(facility.entry), LINE_Y + 34, `${facility.entry} m`, 'dock-name'),
    );

    const docks = (Object.keys(facility.docks) as DockCode[]).sort(
      (a, b) => facility.docks[a] - facility.docks[b],
    );
    for (const dock of docks) {
      const position = facility.docks[dock];
      const x = scale(position);
      const visit = order.indexOf(dock);
      const letter = svgText(x, LINE_Y - 14, dock, 'dock');
      const name = svgText(x, LINE_Y - 28, dockName(dock), 'dock-name');
      const ring = svgEl('circle');
      ring.setAttribute('cx', String(x));
      ring.setAttribute('cy', String(LINE_Y + 22));
      ring.setAttribute('r', '11');
      ring.setAttribute('class', 'badge-ring');
      const badge = svgText(x, LINE_Y + 26, visit === -1 ? '–' : String(visit + 1), 'badge');
      svg.append(name, letter, ring, badge);
    }

    const orderText = document.createElement('p');
    orderText.className = 'order';
    orderText.textContent = `Orden: ${order.length === 0 ? '—' : order.join(' → ')}`;

    const wrap = document.createElement('div');
    wrap.append(svg, orderText);
    this.append(wrap);
  }
}

customElements.define(TAG, BpDockMap);

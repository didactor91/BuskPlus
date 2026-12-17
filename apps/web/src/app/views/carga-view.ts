/**
 * Carga tab view (RFC FR-D4): focusable heading plus the load feature built
 * in T-024. Same lazy-mount pattern as the Mi Ruta view: the feature bundle
 * (planner, truck view, dock map) drags the domain planner in after the view
 * mounts. Light DOM so the router finds `[data-focus]` without crossing
 * shadow boundaries.
 */

const TAG = 'bp-carga-view';

export class BpCargaView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Carga';
    const slot = document.createElement('div');
    slot.className = 'bp-load-slot';
    this.append(heading, slot);
    void import('../../features/load/load-home.js').then(() => {
      slot.replaceChildren(document.createElement('bp-load-home'));
    });
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpCargaView);
}

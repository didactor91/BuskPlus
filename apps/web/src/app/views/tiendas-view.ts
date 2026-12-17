/**
 * Tiendas tab view (RFC FR-D1): focusable heading plus the store search
 * built in T-021. Light DOM so the router finds `[data-focus]` without
 * crossing shadow boundaries.
 */

import '../../features/stores/bp-store-list.js';

const TAG = 'bp-tiendas-view';

export class BpTiendasView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Tiendas';
    const list = document.createElement('bp-store-list');
    this.append(heading, list);
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpTiendasView);
}

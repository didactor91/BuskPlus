/**
 * Mi Ruta tab view (RFC FR-D2): focusable heading plus the route feature
 * built in T-022. Light DOM so the router finds `[data-focus]` without
 * crossing shadow boundaries. The feature bundle (store, editor, switcher)
 * is loaded after the view mounts: it drags the domain and schema packages
 * in, and the route swap should stay as fast as the other tabs.
 */

const TAG = 'bp-ruta-view';

export class BpRutaView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Mi Ruta';
    const slot = document.createElement('div');
    slot.className = 'bp-route-slot';
    this.append(heading, slot);
    void import('../../features/route/route-home.js').then(() => {
      slot.replaceChildren(document.createElement('bp-route-home'));
    });
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpRutaView);
}

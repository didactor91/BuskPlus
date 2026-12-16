/**
 * Guardadas tab view (T-023): focusable heading plus the library feature
 * (guardar, exportar e importar copias v11, con cifrado opcional). Light
 * DOM so the router finds `[data-focus]` without crossing boundaries. The
 * feature bundle (library + plan + Mi Ruta stores) is loaded after the view
 * mounts, like the other tab views.
 */

const TAG = 'bp-guardadas-view';

export class BpGuardadasView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Guardadas';
    const slot = document.createElement('div');
    slot.className = 'bp-library-slot';
    this.append(heading, slot);
    void import('../../features/library/library-home.js').then(() => {
      slot.replaceChildren(document.createElement('bp-library-home'));
    });
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpGuardadasView);
}

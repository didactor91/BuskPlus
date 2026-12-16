/**
 * Plan tab view (RFC FR-D3): focusable heading plus the weekly template
 * built in T-023. Light DOM so the router finds `[data-focus]` without
 * crossing shadow boundaries. The feature bundle (plan store, IndexedDB
 * adapter, Mi Ruta store) is loaded after the view mounts: it drags the
 * domain and schema packages in, and the route swap should stay as fast as
 * the other tabs (same pattern as `ruta-view`).
 */

const TAG = 'bp-plan-view';

export class BpPlanView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Plan';
    const slot = document.createElement('div');
    slot.className = 'bp-plan-slot';
    this.append(heading, slot);
    void import('../../features/plan/plan-home.js').then(() => {
      slot.replaceChildren(document.createElement('bp-plan-home'));
    });
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpPlanView);
}

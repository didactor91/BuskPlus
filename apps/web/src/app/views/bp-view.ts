/**
 * Shared builder for the placeholder tab views (T-020).
 * Each route module registers its own light-DOM element so the lazy router
 * chunk keeps a single responsibility, keeps `${tag}.ts` tiny, and lets the
 * router find a focusable heading without crossing shadow boundaries.
 */

export function defineSimpleView(tag: string, heading: string, description: string): void {
  if (customElements.get(tag) !== undefined) return;

  class BpSimpleView extends HTMLElement {
    connectedCallback(): void {
      this.textContent = '';
      const h2 = document.createElement('h2');
      h2.dataset.focus = '';
      h2.tabIndex = -1;
      h2.textContent = heading;
      const p = document.createElement('p');
      p.className = 'bp-placeholder muted';
      p.textContent = description;
      this.className = 'bp-view';
      this.append(h2, p);
    }
  }

  customElements.define(tag, BpSimpleView);
}

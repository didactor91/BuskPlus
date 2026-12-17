/**
 * Landing route view (RFC FR-P1): focusable heading plus the public
 * landing content built in T-230. Light DOM so the router finds
 * `[data-focus]` without crossing shadow boundaries. The landing is
 * static informative content; it is mounted by its own lazily loaded
 * route (`/bienvenida`) linked from the shell header.
 */

import '../../features/landing/bp-landing.js';

const TAG = 'bp-landing-view';

export class BpLandingView extends HTMLElement {
  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Bienvenida';
    const landing = document.createElement('bp-landing');
    this.append(heading, landing);
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpLandingView);
}

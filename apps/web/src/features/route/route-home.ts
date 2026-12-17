/**
 * bp-route-home: Mi Ruta orchestration (T-022). Owns the route store
 * (localStorage adapter until T-023 brings IndexedDB) and wires
 * `bp-trip-switcher` + `bp-trip-editor` to it. Components stay data-driven:
 * state goes down as attributes/properties, edits come back as events and
 * are written to the store, which persists on every commit. Light DOM so
 * the router finds the view heading without crossing boundaries.
 */
import { BaseElement } from '../../core/base-element.js';
import { localStorageRouteAdapter } from './trips-adapter.js';
import { createRouteStore, type RouteStore } from './route-store.js';
import './bp-trip-switcher.js';
import './bp-trip-editor.js';
import type { BpTripSwitcher, BpTripSwitcherSelectDetail } from './bp-trip-switcher.js';
import type { BpTripEditor, BpTripEditorChangeDetail } from './bp-trip-editor.js';
import type { RouteTrip } from './route-model.js';

const TAG = 'bp-route-home';

const STYLE = `
bp-route-home { display: block; }
bp-route-home .create {
  min-height: 44px; min-width: 44px; padding: 10px 16px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text); font: inherit; font-weight: 650;
}
bp-route-home .create:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

export class BpRouteHome extends BaseElement {
  #store: RouteStore | null = null;
  #built = false;

  static get is(): string {
    return TAG;
  }


  override connectedCallback(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    if (!this.#built) {
      this.#store = createRouteStore(localStorageRouteAdapter());
      this.#build();
      this.#built = true;
    }
    this.#sync();
    super.connectedCallback();
    void this.#hydrate();
  }

  async #hydrate(): Promise<void> {
    if (this.#store === null) return;
    await this.#store.hydrate();
    this.#sync();
  }

  #build(): void {
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'create';
    create.dataset.route = 'create';
    create.textContent = 'Nuevo viaje';
    this.listen(create, 'click', () => {
      this.#store?.createTrip();
      this.#sync();
    });

    const switcher = document.createElement('bp-trip-switcher') as BpTripSwitcher;
    switcher.hidden = true;
    this.listen(switcher, 'select', (event) => {
      const detail = (event as CustomEvent<BpTripSwitcherSelectDetail>).detail;
      if (!detail) return;
      this.#store?.selectTrip(detail.id);
      this.#sync();
    });

    const editor = document.createElement('bp-trip-editor') as BpTripEditor;
    editor.hidden = true;
    this.listen(editor, 'change', (event) => {
      const detail = (event as CustomEvent<BpTripEditorChangeDetail>).detail;
      if (!detail) return;
      this.#store?.setTrip(detail.trip);
      this.#sync();
    });

    this.append(create, switcher, editor);
  }

  #sync(): void {
    const store = this.#store;
    if (store === null) return;
    const state = store.get();
    const switcher = this.querySelector('bp-trip-switcher') as BpTripSwitcher | null;
    if (switcher !== null) {
      const chips = state.trips.map((trip) => ({ id: trip.id, label: trip.label }));
      switcher.hidden = chips.length === 0;
      switcher.setAttribute('trips', JSON.stringify(chips));
      if (state.activeId === null) switcher.removeAttribute('active');
      else switcher.setAttribute('active', state.activeId);
    }
    const editor = this.querySelector('bp-trip-editor') as BpTripEditor | null;
    if (editor === null) return;
    const active: RouteTrip | null = store.activeTrip();
    editor.hidden = active === null;
    if (active !== null) editor.trip = active;
  }
}

customElements.define(TAG, BpRouteHome);

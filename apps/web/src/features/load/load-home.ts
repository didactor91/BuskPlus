/**
 * bp-load-home: Carga orchestration (T-024, RFC FR-D4). Owns a read view of
 * the route store (same localStorage adapter and key as Mi Ruta) and wires
 * `bp-load-planner` + `bp-dock-map` to the active trip. Internal trips get
 * their own card and dock map: `neveras` (D → F) and `carros` need no load
 * plan. The planner keeps the options; `change` echoes them here to refresh
 * the dock map order. Light DOM so the router heading stays reachable.
 */
import type { Facility } from '@buskplu/domain';
import { BaseElement } from '../../core/base-element.js';
import { createRouteStore } from '../route/route-store.js';
import { localStorageRouteAdapter } from '../route/trips-adapter.js';
import type { RouteTrip } from '../route/route-model.js';
import './bp-load-planner.js';
import './bp-dock-map.js';
import type { BpLoadPlanner, BpLoadPlannerChangeDetail } from './bp-load-planner.js';
import type { BpDockMap } from './bp-dock-map.js';
import {
  DEFAULT_FACILITY,
  defaultLoadOptions,
  internalTripCard,
  planTrip,
  type LoadOptions,
} from './load-model.js';

const TAG = 'bp-load-home';

const STYLE = `
bp-load-home { display: block; }
bp-load-home .state { color: var(--muted); padding: var(--pad); border: 1px dashed var(--line); border-radius: var(--r-m); }
bp-load-home .internal { display: grid; gap: var(--gap); padding: var(--pad); background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-m); }
bp-load-home .internal h3 { font-size: 1rem; }
bp-load-home .internal .meters { font-weight: 700; color: var(--accent-text); font-size: 0.875rem; }
bp-load-home .internal ol { margin: 0; padding-left: 20px; display: grid; gap: 6px; font-size: 0.875rem; }
bp-load-home .internal .note { color: var(--muted); font-size: 0.875rem; margin: 0; }
bp-load-home .map h3 { font-size: 1rem; margin: 0 0 var(--gap); }
`;

export class BpLoadHome extends BaseElement {
  #store = createRouteStore(localStorageRouteAdapter());
  #facility: Facility = DEFAULT_FACILITY;
  #options: LoadOptions = { capacity: 30, withEmpties: true, ice: false };
  #hydrated = false;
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
      this.#built = true;
      const planner = document.createElement('bp-load-planner') as BpLoadPlanner;
      planner.hidden = true;
      const map = document.createElement('bp-dock-map') as BpDockMap;
      map.hidden = true;
      this.listen(planner, 'change', (event) => {
        const detail = (event as CustomEvent<BpLoadPlannerChangeDetail>).detail;
        if (!detail) return;
        this.#options = detail;
        this.#syncMap();
      });
      this.append(planner, map);
    }
    void this.#hydrate();
    super.connectedCallback();
  }

  async #hydrate(): Promise<void> {
    if (this.#hydrated) return;
    this.#hydrated = true;
    await this.#store.hydrate();
    this.#sync();
  }

  #sync(): void {
    const planner = this.querySelector('bp-load-planner') as BpLoadPlanner | null;
    const map = this.querySelector('bp-dock-map') as BpDockMap | null;
    if (planner === null || map === null) return;
    for (const node of [...this.childNodes]) {
      if (node instanceof HTMLStyleElement || node === planner || node === map) continue;
      node.remove();
    }
    const trip = this.#store.activeTrip();
    if (trip === null) {
      planner.hidden = true;
      map.hidden = true;
      const state = document.createElement('p');
      state.className = 'state';
      state.textContent = 'Todavía no hay viajes. Crea uno en Mi Ruta o carga el día desde Plan.';
      this.append(state);
      return;
    }
    if (trip.kind === 'neveras') {
      planner.hidden = true;
      map.hidden = false;
      this.#renderInternal('neveras', trip, map);
      return;
    }
    if (trip.kind === 'carros') {
      planner.hidden = true;
      map.hidden = true;
      const state = document.createElement('p');
      state.className = 'state';
      state.textContent = 'Viaje interno de carros: no necesita plan de carga.';
      this.append(state);
      return;
    }
    // Ruta trip: legacy default leaves empties off on the first trip of the shift.
    const first = this.#store.get().trips.findIndex((entry) => entry.id === trip.id) === 0;
    this.#options = defaultLoadOptions(first);
    planner.hidden = false;
    planner.trip = trip;
    planner.facility = this.#facility;
    planner.setAttribute('capacity', String(this.#options.capacity));
    planner.setAttribute('empties', String(this.#options.withEmpties));
    planner.setAttribute('ice', String(this.#options.ice));
    map.hidden = false;
    this.#renderMapSection(map);
    this.#syncMap(trip);
  }

  #renderInternal(kind: 'neveras', trip: RouteTrip, map: BpDockMap): void {
    const card = internalTripCard(kind, this.#facility);
    const section = document.createElement('section');
    section.className = 'internal';
    const heading = document.createElement('h3');
    heading.textContent = 'Viaje interno de neveras';
    const meters = document.createElement('p');
    meters.className = 'meters';
    meters.textContent = `${card.order.join(' → ')} · ${card.meters} m`;
    const steps = document.createElement('ol');
    for (const step of card.steps) {
      const li = document.createElement('li');
      li.textContent = step;
      steps.append(li);
    }
    const note = document.createElement('p');
    note.className = 'note';
    note.textContent = card.note;
    section.append(heading, meters, steps, note);
    this.append(section);
    map.facility = this.#facility;
    map.order = card.order;
    void trip;
  }

  #renderMapSection(map: BpDockMap): void {
    const section = document.createElement('section');
    section.className = 'map';
    const heading = document.createElement('h3');
    heading.textContent = 'Plano de la plataforma';
    section.append(heading);
    map.replaceWith(section);
    section.append(map);
  }

  #syncMap(trip?: RouteTrip): void {
    const map = this.querySelector('bp-dock-map') as BpDockMap | null;
    if (map === null) return;
    const active = trip ?? this.#store.activeTrip();
    if (active === null || active.kind === 'carros') return;
    const order = active.kind === 'neveras'
      ? internalTripCard('neveras', this.#facility).order
      : planTrip(active, this.#facility, this.#options).order;
    map.facility = this.#facility;
    map.order = order;
  }
}

customElements.define(TAG, BpLoadHome);

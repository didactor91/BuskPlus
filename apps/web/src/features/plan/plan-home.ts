/**
 * bp-plan-home: Plan tab orchestration (T-023). Owns the plan store
 * (IndexedDB `plans` adapter) and a Mi Ruta store instance (same persisted
 * key as the route tab) and wires `bp-plan-week` to them. Data goes down as
 * properties, edits come back as `load`/`save` events. Light DOM so the
 * router finds the view heading without crossing boundaries.
 */
import type { Shift } from '@buskplu/schema';
import { BaseElement } from '../../core/base-element.js';
import { PLAN_DAYS, PLAN_SHIFTS, planKey, type PlanWeek, type Weekday } from './plan-model.js';
import { createPlanStore } from './plan-store.js';
import { indexedDbPlanAdapter } from './plan-adapter.js';
import { createRouteStore } from '../route/route-store.js';
import { routeAdapter } from '../route/trips-adapter.js';
import type { RouteTrip } from '../route/route-model.js';
import './bp-plan-week.js';
import type { BpPlanWeek, BpPlanWeekLoadDetail, BpPlanWeekSaveDetail } from './bp-plan-week.js';

const TAG = 'bp-plan-home';

const STYLE = `
bp-plan-home { display: block; }
bp-plan-home .status { margin: 10px 0 0; color: var(--muted); font-size: 14px; min-height: 1.4em; }
`;

const shiftLabel = (shift: Shift): string => PLAN_SHIFTS.find((s) => s.id === shift)?.label ?? '';
const dayLabel = (day: Weekday): string => PLAN_DAYS[day - 1] ?? '';

export class BpPlanHome extends BaseElement {
  #planStore = createPlanStore(indexedDbPlanAdapter());
  #routeStore = createRouteStore(routeAdapter());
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
      this.#build();
      this.#built = true;
    }
    this.#sync();
    super.connectedCallback();
    void this.#hydrate();
  }

  async #hydrate(): Promise<void> {
    await Promise.all([this.#planStore.hydrate(), this.#routeStore.hydrate()]);
    this.#sync();
  }

  #build(): void {
    const status = document.createElement('p');
    status.className = 'status';
    status.dataset.planMessage = '';
    status.setAttribute('role', 'status');

    const week = document.createElement('bp-plan-week') as BpPlanWeek;
    this.listen(week, 'load', (event) => {
      this.#onLoad((event as CustomEvent<BpPlanWeekLoadDetail>).detail);
      this.#sync();
    });
    this.listen(week, 'save', (event) => {
      this.#onSave((event as CustomEvent<BpPlanWeekSaveDetail>).detail);
      this.#sync();
    });

    this.append(status, week);
  }

  #onSave(detail: BpPlanWeekSaveDetail): void {
    const status = this.querySelector('[data-plan-message]');
    const trip: RouteTrip | null = this.#routeStore.activeTrip();
    if (trip === null) {
      if (status !== null)
        status.textContent = 'No hay ningún viaje activo en Mi Ruta para guardar.';
      return;
    }
    this.#planStore.addTemplate(trip, detail.day, detail.shift);
    if (status !== null) {
      status.textContent = `Plantilla guardada para ${dayLabel(detail.day)} · ${shiftLabel(detail.shift)}.`;
    }
  }

  #onLoad(detail: BpPlanWeekLoadDetail): void {
    const status = this.querySelector('[data-plan-message]');
    const week: PlanWeek = this.#planStore.get();
    const entries = week.entries[planKey(detail.day, detail.shift)] ?? [];
    if (entries.length === 0) {
      if (status !== null) {
        status.textContent = `Sin viajes planificados para ${dayLabel(detail.day)} · ${shiftLabel(detail.shift)}.`;
      }
      return;
    }
    for (const entry of entries) {
      this.#routeStore.createTrip();
      const active = this.#routeStore.activeTrip();
      if (active === null) break;
      const loaded: RouteTrip = {
        id: active.id,
        label: entry.name.trim() === '' ? active.label : entry.name,
        kind: entry.kind,
        kmStart: active.kmStart,
        kmEnd: null,
        stops: entry.stops.map((stop) => ({
          storeId: stop.storeId,
          types: [...stop.types],
          carts: 0,
          done: false,
        })),
      };
      this.#routeStore.setTrip(loaded);
    }
    if (status !== null) {
      status.textContent = `Cargados ${entries.length} viajes de ${dayLabel(detail.day)} · ${shiftLabel(detail.shift)} en Mi Ruta.`;
    }
  }

  #sync(): void {
    const week = this.querySelector('bp-plan-week') as BpPlanWeek | null;
    if (week !== null) week.plan = this.#planStore.get();
  }
}

customElements.define(TAG, BpPlanHome);

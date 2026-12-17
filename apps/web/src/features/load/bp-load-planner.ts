/**
 * bp-load-planner: Carga planner (TDD §5.2, RFC FR-D4).
 * Inputs: `trip` property (RouteTrip), `facility` property (domain
 * `Facility`) and the option attributes `capacity` (30|34), `empties` and
 * `ice`. Output: `change` with `{capacity, withEmpties, ice}` whenever an
 * option changes. The plan itself comes from the pure domain `planLoad`;
 * the component renders the state (icon AND text, never color only), the
 * order of docks, the per-stop cart table, the truck columns through
 * `bp-truck-view` and the collapsible empties distribution. When the trip
 * carries no store carts it shows the internal ice trip (C → F) if ice is
 * on. Light DOM (form controls), styles namespaced by tag.
 */
import type { Facility, PlanResult } from '@buskplu/domain';
import { BaseElement } from '../../core/base-element.js';
import type { RouteTrip } from '../route/route-model.js';
import { parseRouteTrip } from '../route/trips-adapter.js';
import { docksFor } from '@buskplu/domain';
import './bp-truck-view.js';
import type { BpTruckView } from './bp-truck-view.js';
import {
  DEFAULT_FACILITY,
  deliveryStepsText,
  hasPlannedCarts,
  internalTripCard,
  orderSteps,
  parseFacility,
  planTrip,
  storeLabel,
  storeName,
  type LoadOptions,
} from './load-model.js';

const TAG = 'bp-load-planner';

export interface BpLoadPlannerChangeDetail {
  readonly capacity: 30 | 34;
  readonly withEmpties: boolean;
  readonly ice: boolean;
}

const STYLE = `
bp-load-planner { display: block; }
bp-load-planner fieldset { display: flex; flex-wrap: wrap; gap: var(--gap); align-items: center; border: 0; padding: 0; margin: 0 0 var(--pad); }
bp-load-planner legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
bp-load-planner label { display: flex; gap: 8px; align-items: center; font-size: 0.875rem; font-weight: 600; }
bp-load-planner input[type="checkbox"] { width: 24px; height: 24px; accent-color: var(--accent-text); }
bp-load-planner select {
  min-height: 44px; padding: 8px 12px; border: 1px solid var(--line);
  border-radius: var(--r-m); background: var(--surface); color: var(--text); font: inherit;
}
bp-load-planner select:focus-visible, bp-load-planner input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-load-planner .state { min-height: 24px; font-size: 0.875rem; font-weight: 650; margin: 0 0 var(--gap); }
bp-load-planner .meta { color: var(--muted); font-size: 0.875rem; margin: 0 0 var(--pad); }
bp-load-planner h3 { font-size: 1rem; margin: 0 0 var(--gap); }
bp-load-planner .steps { margin: 0 0 var(--pad); padding-left: 20px; display: grid; gap: 6px; font-size: 0.875rem; }
bp-load-planner .steps b { font-weight: 700; }
bp-load-planner .tablewrap { overflow-x: auto; margin: 0 0 var(--pad); }
bp-load-planner table { border-collapse: collapse; font-size: 0.875rem; min-width: 22rem; }
bp-load-planner th, bp-load-planner td { border: 1px solid var(--line); padding: 8px 10px; text-align: left; }
bp-load-planner th { background: var(--surface); font-size: 0.875rem; }
bp-load-planner details { margin: 0 0 var(--pad); border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface); padding: 10px var(--pad); }
bp-load-planner summary { min-height: 44px; display: flex; align-items: center; font-weight: 650; font-size: 0.875rem; cursor: pointer; }
bp-load-planner .empties { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 6px; font-size: 0.875rem; }
bp-load-planner .how { color: var(--muted); font-size: 0.75rem; margin: 8px 0 0; }
bp-load-planner .note { color: var(--muted); font-size: 0.875rem; margin: 0; }
`;

/** Status line of the plan state: icon AND text (legacy v11 wording). */
const statusText = (result: PlanResult): string => {
  if (result.over > 0) return `⚠ Sobran ${result.over} carros: hace falta otro viaje`;
  if (result.blocked > 0) return `⚠ ${result.blocked} carros a reordenar en destino`;
  if (result.emptyMoves > 0) return `⚠ Sin bloqueos, pero ${result.emptyMoves} vacíos a mover`;
  return '✓ Se carga y se reparte sin mover carros';
};

export class BpLoadPlanner extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['capacity', 'empties', 'ice'];
  }

  #trip: RouteTrip | null = null;
  #facility: Facility = DEFAULT_FACILITY;
  #capacity: 30 | 34 = 30;
  #withEmpties = true;
  #ice = false;
  #built = false;

  static get is(): string {
    return TAG;
  }

  /** Validation boundary for the `trip` property input (same as the editor). */
  set trip(value: unknown) {
    const next = parseRouteTrip(value);
    if (next === null && this.#trip === null) return;
    this.#trip = next;
    this.requestRender();
  }

  get trip(): RouteTrip | null {
    return this.#trip;
  }

  /** Validation boundary for the `facility` property input. */
  set facility(value: unknown) {
    const parsed = parseFacility(value);
    if (parsed === null) return;
    this.#facility = parsed;
    this.requestRender();
  }

  get facility(): Facility {
    return this.#facility;
  }

  get options(): LoadOptions {
    return { capacity: this.#capacity, withEmpties: this.#withEmpties, ice: this.#ice };
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    if (name === 'capacity') {
      const parsed = Number(newValue);
      if (parsed === 30 || parsed === 34) this.#capacity = parsed;
    } else if (name === 'empties') {
      this.#withEmpties = newValue === 'true';
    } else if (name === 'ice') {
      this.#ice = newValue === 'true';
    }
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
    super.connectedCallback();
  }

  #build(): void {
    const form = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Opciones de carga';
    form.append(legend);

    const emptiesLabel = document.createElement('label');
    const empties = document.createElement('input');
    empties.type = 'checkbox';
    empties.dataset['opt'] = 'empties';
    emptiesLabel.append(empties, document.createTextNode('Llevo vacíos (paso primero por D)'));

    const iceLabel = document.createElement('label');
    const ice = document.createElement('input');
    ice.type = 'checkbox';
    ice.dataset['opt'] = 'ice';
    iceLabel.append(ice, document.createTextNode('Hielo: cargo en C y lo llevo a F'));

    const capacityLabel = document.createElement('label');
    const capacityText = document.createElement('span');
    capacityText.textContent = 'Capacidad';
    const capacity = document.createElement('select');
    capacity.dataset['opt'] = 'capacity';
    for (const value of ['30', '34']) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value === '30' ? '30 carros (3×10)' : '34 carros (girados)';
      capacity.append(option);
    }
    capacityLabel.append(capacityText, capacity);

    form.append(emptiesLabel, iceLabel, capacityLabel);
    this.listen(form, 'change', (event) => {
      this.#onOptionChange(event);
    });

    const result = document.createElement('div');
    result.className = 'result';
    result.append(
      this.#el('p', 'state', { role: 'status' }),
      this.#el('p', 'meta'),
      this.#heading('Orden de muelles'),
      this.#el('ol', 'steps'),
      this.#heading('Carros por tienda y muelle'),
      this.#table(),
      this.#heading('Camión visto desde arriba'),
      document.createElement('bp-truck-view'),
      this.#details('empties'),
      this.#details('how'),
      this.#el('p', 'note'),
    );

    this.append(form, result);
    this.renderNow();
  }

  #el(tag: string, className: string, attributes?: Record<string, string>): HTMLElement {
    const node = document.createElement(tag);
    node.className = className;
    for (const [name, value] of Object.entries(attributes ?? {})) node.setAttribute(name, value);
    return node;
  }

  #heading(text: string): HTMLElement {
    const node = document.createElement('h3');
    node.textContent = text;
    return node;
  }

  #table(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'tablewrap';
    const table = document.createElement('table');
    table.setAttribute('aria-label', 'Carros por tienda y muelle');
    const head = document.createElement('tr');
    for (const label of ['#', 'Tienda', 'Tipos', 'Muelles', 'Carros']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      head.append(th);
    }
    const thead = document.createElement('thead');
    thead.append(head);
    const tbody = document.createElement('tbody');
    tbody.dataset['role'] = 'rows';
    table.append(thead, tbody);
    wrap.append(table);
    return wrap;
  }

  #details(kind: 'empties' | 'how'): HTMLDetailsElement {
    const details = document.createElement('details');
    details.dataset['detail'] = kind;
    const summary = document.createElement('summary');
    details.append(summary);
    if (kind === 'empties') {
      details.append(this.#el('ol', 'empties'));
    } else {
      summary.textContent = 'Cómo se calcula';
      const text = document.createElement('p');
      text.className = 'how';
      text.textContent =
        'Distancias estimadas desde tus medidas. Cada muelle se visita una vez, D primero si llevas vacíos y G al final. Se supone que cargas tantos vacíos como carros dejas en cada parada y que las columnas llevan los mismos carros por la cincha.';
      details.append(text);
    }
    return details;
  }

  #onOptionChange(event: Event): void {
    // The native change must not escape the component: hosts only get the
    // typed `change` CustomEvent emitted below.
    event.stopPropagation();
    const target = event.target;
    if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLSelectElement)) return;
    const key = target.dataset['opt'];
    if (key === 'empties' && target instanceof HTMLInputElement) {
      this.#withEmpties = target.checked;
    } else if (key === 'ice' && target instanceof HTMLInputElement) {
      this.#ice = target.checked;
    } else if (key === 'capacity' && target instanceof HTMLSelectElement) {
      this.#capacity = target.value === '34' ? 34 : 30;
    } else {
      return;
    }
    this.setAttribute('capacity', String(this.#capacity));
    this.setAttribute('empties', String(this.#withEmpties));
    this.setAttribute('ice', String(this.#ice));
    this.dispatchEvent(
      new CustomEvent<BpLoadPlannerChangeDetail>('change', {
        detail: this.options,
        bubbles: true,
        composed: true,
      }),
    );
    this.requestRender();
  }

  override render(): void {
    const state = this.querySelector<HTMLElement>('.result .state');
    const meta = this.querySelector<HTMLElement>('.result .meta');
    if (state === null || meta === null) return;
    const truck = this.querySelector('bp-truck-view') as BpTruckView | null;
    const steps = this.querySelector<HTMLElement>('.result .steps');
    const note = this.querySelector<HTMLElement>('.result .note');
    const tableWrap = this.querySelector<HTMLElement>('.result .tablewrap');
    const empties = this.querySelector<HTMLDetailsElement>('details[data-detail="empties"]');
    if (
      truck === null ||
      steps === null ||
      note === null ||
      tableWrap === null ||
      empties === null
    ) {
      return;
    }

    this.#syncControls();
    const trip = this.#trip;
    if (trip === null) {
      this.#hideResult(truck, tableWrap, empties);
      steps.replaceChildren();
      note.textContent = '';
      meta.textContent = '';
      state.textContent = 'No hay viaje activo: crea uno en Mi Ruta o carga el día desde Plan.';
      return;
    }

    if (!hasPlannedCarts(trip)) {
      this.#renderInternalOrEmpty(state, meta, steps, truck, tableWrap, empties, note);
      return;
    }

    let result: PlanResult;
    try {
      result = planTrip(trip, this.#facility, this.options);
    } catch {
      this.#hideResult(truck, tableWrap, empties);
      steps.replaceChildren();
      note.textContent = '';
      meta.textContent = '';
      state.textContent = 'No se pudo calcular la carga con estos datos.';
      return;
    }

    const loaded = result.columns.reduce((total, column) => total + column.length, 0);
    const columnCounts = result.columns.map((column) => column.length).join(' / ');
    state.textContent = statusText(result);
    meta.textContent = `${loaded} / ${this.#capacity} carros · ${columnCounts} por columna · ${result.meters} m · Orden: ${result.order.join(' → ')}`;

    const orderList = document.createElement('ol');
    orderList.className = 'steps';
    for (const step of orderSteps(result, trip, this.#ice)) {
      const li = document.createElement('li');
      li.textContent = step;
      orderList.append(li);
    }
    steps.replaceChildren(...orderList.children);

    this.#renderCartTable(tableWrap, trip);
    truck.hidden = false;
    truck.columns = result.columns;

    empties.hidden = false;
    const summary = empties.querySelector('summary');
    if (summary !== null) {
      summary.textContent = `Reparto: dónde van los vacíos${
        result.emptyMoves > 0 ? ` (${result.emptyMoves} a mover)` : ''
      }`;
    }
    const emptiesList = document.createElement('ol');
    emptiesList.className = 'empties';
    for (const text of deliveryStepsText(result, trip)) {
      const li = document.createElement('li');
      li.textContent = text;
      emptiesList.append(li);
    }
    empties.querySelector('.empties')?.replaceWith(emptiesList);

    note.textContent = '';
  }

  #renderInternalOrEmpty(
    state: HTMLElement,
    meta: HTMLElement,
    steps: HTMLElement,
    truck: BpTruckView,
    tableWrap: HTMLElement,
    empties: HTMLDetailsElement,
    note: HTMLElement,
  ): void {
    const card = internalTripCard('hielo', this.#facility);
    const internal = this.#ice;
    state.textContent = internal
      ? `Viaje interno de hielo: ${card.order.join(' → ')} · ${card.meters} m.`
      : 'No hay carros que cargar. Añade tiendas con tipos y carros en Mi Ruta (ej. 28 (V) + 19 (T)).';
    meta.textContent = '';
    const orderList = document.createElement('ol');
    orderList.className = 'steps';
    for (const step of internal ? card.steps : []) {
      const li = document.createElement('li');
      li.textContent = step;
      orderList.append(li);
    }
    steps.replaceChildren(...orderList.children);
    truck.hidden = true;
    tableWrap.hidden = true;
    this.#clearCartTable(tableWrap);
    empties.hidden = true;
    note.textContent = internal ? card.note : '';
  }

  #clearCartTable(tableWrap: HTMLElement): void {
    const tbody = tableWrap.querySelector('tbody');
    if (tbody !== null) tbody.replaceChildren();
  }

  #hideResult(truck: BpTruckView, tableWrap: HTMLElement, empties: HTMLDetailsElement): void {
    truck.hidden = true;
    tableWrap.hidden = true;
    empties.hidden = true;
  }

  #syncControls(): void {
    const empties = this.querySelector('input[data-opt="empties"]');
    const ice = this.querySelector('input[data-opt="ice"]');
    const capacity = this.querySelector('select[data-opt="capacity"]');
    if (empties instanceof HTMLInputElement) empties.checked = this.#withEmpties;
    if (ice instanceof HTMLInputElement) ice.checked = this.#ice;
    if (capacity instanceof HTMLSelectElement) capacity.value = String(this.#capacity);
  }

  #renderCartTable(tableWrap: HTMLElement, trip: RouteTrip): void {
    tableWrap.hidden = false;
    const tbody = tableWrap.querySelector('tbody');
    if (tbody === null) return;
    const rows = document.createElement('tbody');
    rows.dataset['role'] = 'rows';
    trip.stops.forEach((stop, index) => {
      const docks = docksFor(stop.types);
      const tr = document.createElement('tr');
      const cells = [
        String(index + 1),
        `${storeLabel(stop.storeId)} ${storeName(stop.storeId)}`,
        stop.types.length === 0 ? '–' : stop.types.join(' '),
        docks.length === 0 ? '–' : docks.join(' '),
        String(stop.carts),
      ];
      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      }
      rows.append(tr);
    });
    tbody.replaceWith(rows);
  }
}

customElements.define(TAG, BpLoadPlanner);

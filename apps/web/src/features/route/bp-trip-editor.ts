/**
 * bp-trip-editor: Mi Ruta editor for one trip (TDD §5.2, RFC FR-D2).
 * Input: `trip` property (RouteTrip). Outputs: `change` with the updated
 * trip after any edit (types, carts, hecha, km, add, remove) and `done`
 * with `{index, done}` when a stop's hecha state flips. The component is
 * stateless towards the host beyond the emitted trip: hosts write the trip
 * back to their store and echo the property. Light DOM because it hosts
 * form controls; styles namespaced by tag.
 */
import { docksFor, parseTrip } from '@buskplu/domain';
import type { IgnoredToken } from '@buskplu/domain';
import { BaseElement } from '../../core/base-element.js';
import type { LoadType } from '@buskplu/schema';
import type { RouteStop, RouteTrip } from './route-model.js';
import { sortTypes } from './route-model.js';
import { parseRouteTrip } from './trips-adapter.js';
import { storeCatalog } from './store-catalog.js';
import './bp-type-picker.js';
import './bp-cart-stepper.js';
import type { BpTypePicker, BpTypePickerChangeDetail } from './bp-type-picker.js';
import type { BpCartStepper, BpCartStepperChangeDetail } from './bp-cart-stepper.js';

const TAG = 'bp-trip-editor';

export interface BpTripEditorChangeDetail {
  readonly trip: RouteTrip;
}

export interface BpTripEditorDoneDetail {
  readonly index: number;
  readonly done: boolean;
}

const CATALOG: readonly string[] = storeCatalog().map((store) => store.shopId);
const NAMES = new Map(storeCatalog().map((store) => [store.shopId, store.name]));

const IGNORED_REASON_TEXT: Readonly<Record<IgnoredToken['reason'], string>> = {
  'unknown-id': 'id desconocido',
  'unknown-token': 'token desconocido',
  'unsupported-type': 'tipo sin muelle',
};

const KM_PATTERN = /^\d{1,7}$/;

const STYLE = `
bp-trip-editor { display: block; }
bp-trip-editor .empty { color: var(--muted); padding: var(--pad); border: 1px dashed var(--line); border-radius: var(--r-m); }
bp-trip-editor .summary { min-height: 24px; color: var(--muted); font-size: 0.875rem; font-weight: 600; }
bp-trip-editor .km { display: grid; grid-template-columns: 1fr 1fr; gap: var(--gap); }
bp-trip-editor .km label { display: grid; gap: 4px; font-weight: 600; font-size: 0.875rem; }
bp-trip-editor .km span { color: var(--muted); }
bp-trip-editor .km input {
  min-height: 44px; padding: 10px 12px; text-align: right;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: 650 1.05rem var(--mono);
}
bp-trip-editor .km input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-trip-editor .notice { min-height: 20px; font-size: 0.875rem; color: var(--danger); }
bp-trip-editor .notice:empty { display: none; }
bp-trip-editor .add { display: flex; gap: var(--gap); align-items: stretch; }
bp-trip-editor .add input {
  flex: 1; min-height: 44px; padding: 10px 12px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text); font: inherit;
}
bp-trip-editor .add input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-trip-editor .add button {
  min-height: 44px; min-width: 44px; padding: 10px 16px;
  border: 0; border-radius: var(--r-m);
  background: var(--accent); color: var(--on-accent); font-weight: 700;
}
bp-trip-editor .add button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-trip-editor .hint { font-size: 0.75rem; color: var(--muted); }
bp-trip-editor .stops { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--gap); }
bp-trip-editor .stop {
  display: grid; gap: 8px; padding: var(--pad);
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-m);
}
bp-trip-editor .stop[data-done="true"] { border-color: var(--ok); }
bp-trip-editor .stop-head { display: flex; gap: var(--gap); align-items: baseline; flex-wrap: wrap; }
bp-trip-editor .stop-id {
  font: 700 1rem var(--mono); color: var(--accent-text);
  background: var(--accent-soft); border-radius: var(--r-s); padding: 2px 8px;
}
bp-trip-editor .stop[data-done="true"] .stop-id { background: var(--ok); color: #fff; }
bp-trip-editor .stop-name { font-weight: 650; font-size: 0.875rem; }
bp-trip-editor .stop-row { display: flex; flex-wrap: wrap; gap: var(--gap); align-items: center; }
bp-trip-editor .stop-row bp-cart-stepper { flex: 0 1 auto; }
bp-trip-editor button[data-stop] {
  min-height: 44px; min-width: 44px; padding: 10px 14px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text); font: inherit; font-weight: 650;
}
bp-trip-editor button[data-stop="done"][aria-pressed="true"] {
  background: var(--ok); border-color: transparent; color: #fff;
}
bp-trip-editor button[data-stop="remove"] { color: var(--danger); border-color: var(--danger); }
bp-trip-editor button[data-stop]:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-trip-editor .docks { font-size: 0.75rem; color: var(--muted); margin: 0; }
`;

export class BpTripEditor extends BaseElement {
  #trip: RouteTrip | null = null;
  #notice = '';
  #built = false;
  #builtTripId: string | null = null;
  #renderedSignature = '';

  static get is(): string {
    return TAG;
  }


  #clearExceptStyle(): void {
    for (const node of [...this.childNodes]) {
      if (node instanceof HTMLStyleElement) continue;
      node.remove();
    }
  }

  /** Structural validation boundary for the `trip` property input. */
  set trip(value: unknown) {
    const next = parseRouteTrip(value);
    if (next === null && this.#trip === null) return;
    const idChanged = next?.id !== this.#trip?.id;
    if (next !== null && this.#trip !== null && next.id === this.#trip.id) {
      if (JSON.stringify(next) === JSON.stringify(this.#trip)) return;
    }
    this.#trip = next;
    if (idChanged) this.#notice = '';
    this.#renderedSignature = '';
    this.requestRender();
  }

  get trip(): RouteTrip | null {
    return this.#trip;
  }

  override render(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    const trip = this.#trip;
    if (trip === null) {
      if (this.#built) {
        this.#clearExceptStyle();
        this.#built = false;
        this.#builtTripId = null;
        this.#renderedSignature = '';
      }
      this.#showEmpty();
      return;
    }
    if (!this.#built) {
      this.#clearExceptStyle();
      this.#buildSkeleton();
      this.#built = true;
      this.#builtTripId = trip.id;
      this.#renderedSignature = '';
    }
    this.#sync(trip);
  }

  #showEmpty(): void {
    if (this.querySelector('.empty') !== null) return;
    this.#clearExceptStyle();
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'Crea un viaje para empezar a añadir paradas.';
    this.append(empty);
  }

  #buildSkeleton(): void {
    const summary = document.createElement('p');
    summary.className = 'summary';
    summary.setAttribute('aria-label', 'Resumen del viaje');

    const km = document.createElement('div');
    km.className = 'km';
    km.append(
      this.#kmField('start', 'Km inicial', 'bp-trip-km-start'),
      this.#kmField('end', 'Km final', 'bp-trip-km-end'),
    );

    const notice = document.createElement('p');
    notice.className = 'notice';
    notice.setAttribute('role', 'status');

    const form = document.createElement('form');
    form.className = 'add';
    form.autocomplete = 'off';
    const addInput = document.createElement('input');
    addInput.type = 'text';
    addInput.dataset.add = 'stores';
    addInput.autocapitalize = 'characters';
    addInput.spellcheck = false;
    addInput.placeholder = 'Añadir tiendas: 28 (V) + 19 (T)';
    addInput.setAttribute('aria-label', 'IDs de las tiendas a añadir al viaje');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.dataset.add = 'submit';
    submit.textContent = 'Añadir';
    form.append(addInput, submit);
    this.listen(form, 'submit', (event) => {
      event.preventDefault();
      this.#onAdd(addInput.value);
      addInput.value = '';
    });

    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'En el texto, (T) = S+V+C+P y (F) = P+V+C.';

    const stops = document.createElement('ol');
    stops.className = 'stops';
    stops.addEventListener('click', (event) => this.#onStopClick(event));
    this.listen(stops, 'change', (event) => this.#onStopChange(event));

    this.append(summary, km, notice, form, hint, stops);
  }

  #kmField(which: 'start' | 'end', label: string, id: string): HTMLElement {
    const wrap = document.createElement('label');
    wrap.htmlFor = id;
    const span = document.createElement('span');
    span.textContent = label;
    const field = document.createElement('input');
    field.type = 'text';
    field.inputMode = 'numeric';
    field.dataset.km = which;
    field.id = id;
    field.autocomplete = 'off';
    this.listen(field, 'change', (event) => {
      // The component emits its own `change` with the updated trip; keep the
      // raw input change from bubbling past the editor.
      event.stopPropagation();
      this.#onKm(which, field);
    });
    wrap.append(span, field);
    return wrap;
  }

  #sync(trip: RouteTrip): void {
    const summary = this.querySelector<HTMLElement>('.summary');
    if (summary !== null) {
      const doneCount = trip.stops.filter((stop) => stop.done).length;
      const cartTotal = trip.stops.reduce((total, stop) => total + stop.carts, 0);
      summary.textContent = `Hechas: ${doneCount}/${trip.stops.length} · Carros: ${cartTotal}`;
    }

    const start = this.querySelector<HTMLInputElement>('input[data-km="start"]');
    if (start !== null && document.activeElement !== start) {
      start.value = trip.kmStart === null ? '' : String(trip.kmStart);
    }
    const end = this.querySelector<HTMLInputElement>('input[data-km="end"]');
    if (end !== null && document.activeElement !== end) {
      end.value = trip.kmEnd === null ? '' : String(trip.kmEnd);
    }

    const notice = this.querySelector<HTMLElement>('.notice');
    if (notice !== null) notice.textContent = this.#notice;

    if (this.#builtTripId !== trip.id) {
      this.#renderedSignature = '';
      this.#builtTripId = trip.id;
    }
    const signature = JSON.stringify(trip.stops);
    if (signature !== this.#renderedSignature) {
      this.#renderStops(trip);
      this.#renderedSignature = signature;
    }
  }

  #renderStops(trip: RouteTrip): void {
    const stops = this.querySelector<HTMLElement>('.stops');
    if (stops === null) return;
    stops.replaceChildren();
    trip.stops.forEach((stop, index) => {
      stops.append(this.#buildStop(stop, index));
    });
  }

  #buildStop(stop: RouteStop, index: number): HTMLElement {
    const row = document.createElement('li');
    row.className = 'stop';
    row.dataset.storeId = stop.storeId;
    row.dataset.index = String(index);
    if (stop.done) row.dataset.done = 'true';

    const head = document.createElement('div');
    head.className = 'stop-head';
    const id = document.createElement('span');
    id.className = 'stop-id';
    id.textContent = stop.storeId;
    const name = document.createElement('span');
    name.className = 'stop-name';
    name.textContent = NAMES.get(stop.storeId) ?? stop.storeId;
    head.append(id, name);

    const picker = document.createElement('bp-type-picker') as BpTypePicker;
    picker.types = stop.types;

    const stepper = document.createElement('bp-cart-stepper') as BpCartStepper;
    stepper.setAttribute('value', String(stop.carts));

    const actionRow = document.createElement('div');
    actionRow.className = 'stop-row';
    const done = document.createElement('button');
    done.type = 'button';
    done.dataset.stop = 'done';
    done.setAttribute('aria-pressed', stop.done ? 'true' : 'false');
    done.textContent = stop.done ? 'Hecha' : 'Marcar hecha';
    actionRow.append(stepper, done);

    const docks = document.createElement('p');
    docks.className = 'docks';
    const dockCodes = docksFor(stop.types);
    docks.textContent = dockCodes.length > 0 ? `Muelles: ${dockCodes.join(' · ')}` : '';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.stop = 'remove';
    remove.textContent = 'Quitar de este viaje';

    row.append(head, picker, actionRow, docks, remove);
    return row;
  }

  #emitChange(trip: RouteTrip): void {
    this.#trip = trip;
    this.dispatchEvent(
      new CustomEvent<BpTripEditorChangeDetail>('change', {
        detail: { trip },
        bubbles: true,
        composed: true,
      }),
    );
    this.requestRender();
  }

  #setNotice(text: string): void {
    this.#notice = text;
    const notice = this.querySelector<HTMLElement>('.notice');
    if (notice !== null) notice.textContent = text;
  }

  #onAdd(text: string): void {
    const trip = this.#trip;
    if (trip === null || text.trim() === '') return;
    const parsed = parseTrip(text, CATALOG);
    if (parsed.stops.length === 0) {
      const ignored = this.#ignoredText(parsed.ignored);
      this.#setNotice(ignored !== '' ? ignored : 'No se ha reconocido ninguna tienda en el texto.');
      return;
    }
    const next = trip.stops.map((stop) => ({ ...stop, types: [...stop.types] }));
    for (const parsedStop of parsed.stops) {
      const existing = next.find((stop) => stop.storeId === parsedStop.id);
      if (existing !== undefined) {
        existing.types = sortTypes([...existing.types, ...parsedStop.types]);
        continue;
      }
      next.push({
        storeId: parsedStop.id,
        types: [...parsedStop.types],
        carts: 0,
        done: false,
      });
    }
    this.#setNotice(this.#ignoredText(parsed.ignored));
    this.#emitChange({ ...trip, stops: next });
  }

  #ignoredText(ignored: readonly IgnoredToken[]): string {
    if (ignored.length === 0) return '';
    const parts = ignored.map(
      (entry) => `${entry.token} (${IGNORED_REASON_TEXT[entry.reason]})`,
    );
    return `Ignorado: ${parts.join(', ')}`;
  }

  #onKm(which: 'start' | 'end', field: HTMLInputElement): void {
    const trip = this.#trip;
    if (trip === null) return;
    const raw = field.value.trim();
    if (raw === '') {
      const current = which === 'start' ? trip.kmStart : trip.kmEnd;
      if (current === null) return;
      const cleared = which === 'start' ? { ...trip, kmStart: null } : { ...trip, kmEnd: null };
      this.#setNotice('');
      this.#emitChange(cleared);
      return;
    }
    if (!KM_PATTERN.test(raw)) {
      this.#setNotice('Introduce un número de km válido (entero, sin decimales).');
      field.value = '';
      return;
    }
    const km = Number.parseInt(raw, 10);
    if (which === 'start') {
      if (trip.kmEnd !== null && km > trip.kmEnd) {
        this.#setNotice('El km inicial no puede ser mayor que el km final.');
        return;
      }
      this.#setNotice('');
      this.#emitChange({ ...trip, kmStart: km });
      return;
    }
    if (trip.kmStart !== null && km < trip.kmStart) {
      this.#setNotice('El km final no puede ser menor que el km inicial.');
      return;
    }
    this.#setNotice('');
    this.#emitChange({ ...trip, kmEnd: km });
  }

  #onStopClick(event: MouseEvent): void {
    const trip = this.#trip;
    if (trip === null) return;
    const target = event.target instanceof Element
      ? event.target.closest<HTMLElement>('button[data-stop]')
      : null;
    if (target === null) return;
    const row = target.closest<HTMLElement>('li.stop');
    const index = row?.dataset.index !== undefined ? Number.parseInt(row.dataset.index, 10) : -1;
    if (!Number.isInteger(index) || index < 0 || index >= trip.stops.length) return;
    if (target.dataset.stop === 'done') {
      const nextDone = !trip.stops[index]?.done;
      this.#emitChange({
        ...trip,
        stops: trip.stops.map((stop, position) =>
          position === index ? { ...stop, done: nextDone } : stop,
        ),
      });
      this.dispatchEvent(
        new CustomEvent<BpTripEditorDoneDetail>('done', {
          detail: { index, done: nextDone },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    if (target.dataset.stop === 'remove') {
      this.#emitChange({
        ...trip,
        stops: trip.stops.filter((_, position) => position !== index),
      });
    }
  }

  #onStopChange(event: Event): void {
    const trip = this.#trip;
    if (trip === null) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tag = target.tagName;
    if (tag !== 'BP-TYPE-PICKER' && tag !== 'BP-CART-STEPPER') return;
    const row = target.closest<HTMLElement>('li.stop');
    const index = row?.dataset.index !== undefined ? Number.parseInt(row.dataset.index, 10) : -1;
    if (!Number.isInteger(index) || index < 0 || index >= trip.stops.length) return;
    const detail = (event as CustomEvent).detail;
    if (tag === 'BP-TYPE-PICKER') {
      const value = (detail as BpTypePickerChangeDetail | undefined)?.value;
      if (!Array.isArray(value)) return;
      this.#emitChange({
        ...trip,
        stops: trip.stops.map((stop, position) =>
          position === index ? { ...stop, types: [...(value as readonly LoadType[])] } : stop,
        ),
      });
      return;
    }
    const value = (detail as BpCartStepperChangeDetail | undefined)?.value;
    if (typeof value !== 'number') return;
    this.#emitChange({
      ...trip,
      stops: trip.stops.map((stop, position) =>
        position === index ? { ...stop, carts: value } : stop,
      ),
    });
  }
}

customElements.define(TAG, BpTripEditor);

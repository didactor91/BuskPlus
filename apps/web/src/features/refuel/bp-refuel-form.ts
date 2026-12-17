/**
 * bp-refuel-form: the repostajes form (RFC §4.1 FR-D8): fecha, camión
 * (searchable via `bp-select-search`, driver default first), km and litros.
 * Validates with the pure rules of `refuel-model.ts` on submit and shows
 * typed field errors as text (`aria-invalid` + `aria-describedby`, never
 * color only). On valid input it emits `refuel-submit` with the built
 * `CreateRefuelInput` (client UUIDv7 id); the host does the POST and
 * reports the outcome through `reportSaved()` / `showError()`.
 */
import { BaseElement } from '../../core/base-element.js';
import '../publish/bp-select-search.js';
import type { BpSelectSearch } from '../publish/bp-select-search.js';
import type { TruckOption } from '../publish/publish-model.js';
import {
  buildRefuelInput,
  validateRefuel,
  type RefuelFieldErrors,
  type RefuelFormValues,
  type RefuelInput,
} from './refuel-model.js';
import { todayIso } from '../publish/publish-model.js';

const TAG = 'bp-refuel-form';

export interface BpRefuelFormSubmitDetail {
  readonly input: RefuelInput;
}

const STYLE = `
bp-refuel-form { display: block; }
bp-refuel-form .field { display: block; margin-bottom: 10px; }
bp-refuel-form .field > span { display: block; margin-bottom: 4px; font-size: 0.875rem; font-weight: 650; }
bp-refuel-form input[type="date"], bp-refuel-form input[type="number"] {
  box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--text); font: inherit; font-size: 0.875rem;
}
bp-refuel-form input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-refuel-form .field-error { margin: 4px 0 0; font-size: 0.875rem; color: var(--danger); }
bp-refuel-form .refuel-submit {
  min-height: 44px; min-width: 44px; padding: 10px 18px;
  border: 1px solid var(--accent-text); border-radius: var(--r-m);
  background: var(--accent-soft); color: var(--accent-text);
  font: inherit; font-weight: 650; font-size: 0.875rem;
}
bp-refuel-form .refuel-submit:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

const errorIdOf = (key: string): string => `bp-refuel-error-${key}`;

export class BpRefuelForm extends BaseElement {
  #built = false;

  static get is(): string {
    return TAG;
  }

  constructor() {
    super();
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.append(style);
  }

  override connectedCallback(): void {
    if (!this.#built) {
      this.#build();
      this.#built = true;
    }
    super.connectedCallback();
  }

  /** Truck options for the searchable select; the default stays first. */
  set trucks(options: readonly TruckOption[]) {
    const select = this.querySelector<BpSelectSearch>('bp-select-search[data-role="truck"]');
    if (select === null) return;
    select.setAttribute(
      'options',
      JSON.stringify(options.map((truck) => ({ value: truck.id, label: truck.label }))),
    );
    if (options.length > 0 && select.value === '') {
      const first = options[0];
      if (first !== undefined) select.value = first.id;
    }
  }

  get values(): RefuelFormValues {
    const date = this.querySelector<HTMLInputElement>('input.refuel-date');
    const truck = this.querySelector<BpSelectSearch>('bp-select-search[data-role="truck"]');
    const km = this.querySelector<HTMLInputElement>('input.refuel-km');
    const liters = this.querySelector<HTMLInputElement>('input.refuel-liters');
    const toNumber = (raw: string | undefined): number | null => {
      if (raw === undefined || raw === '') return null;
      const parsed = Number(raw);
      return Number.isNaN(parsed) ? null : parsed;
    };
    return {
      refuelDate: date?.value ?? '',
      truckId: truck === null || truck.value === '' ? null : truck.value,
      km: toNumber(km?.value),
      liters: toNumber(liters?.value),
    };
  }

  /** Shows a typed error from the api/host (role=alert region). */
  showError(message: string): void {
    const region = this.querySelector<HTMLElement>('.refuel-error');
    if (region === null) return;
    region.textContent = message;
    region.hidden = false;
  }

  /** Clears the host error region. */
  clearError(): void {
    const region = this.querySelector<HTMLElement>('.refuel-error');
    if (region !== null) {
      region.textContent = '';
      region.hidden = true;
    }
  }

  /** Success report: clears errors and resets the numeric fields. */
  reportSaved(): void {
    this.clearError();
    this.#clearFieldErrors();
    for (const field of this.querySelectorAll<HTMLInputElement>('input[type="number"]')) {
      field.value = '';
    }
  }

  #build(): void {
    const dateField = document.createElement('label');
    dateField.className = 'field';
    const dateLabel = document.createElement('span');
    dateLabel.textContent = 'Fecha';
    const date = document.createElement('input');
    date.type = 'date';
    date.className = 'refuel-date';
    date.value = todayIso();
    const dateError = document.createElement('p');
    dateError.className = 'field-error';
    dateError.id = errorIdOf('refuelDate');
    dateError.dataset.errorFor = 'refuelDate';
    dateField.append(dateLabel, date, dateError);

    const truckField = document.createElement('div');
    truckField.className = 'field';
    const truckLabel = document.createElement('span');
    truckLabel.textContent = 'Camión';
    const truck = document.createElement('bp-select-search') as BpSelectSearch;
    truck.setAttribute('label', 'Camión');
    truck.dataset.role = 'truck';
    const truckError = document.createElement('p');
    truckError.className = 'field-error';
    truckError.id = errorIdOf('truckId');
    truckError.dataset.errorFor = 'truckId';
    truckField.append(truckLabel, truck, truckError);

    const kmField = document.createElement('label');
    kmField.className = 'field';
    const kmLabel = document.createElement('span');
    kmLabel.textContent = 'Km';
    const km = document.createElement('input');
    km.type = 'number';
    km.className = 'refuel-km';
    km.min = '0';
    km.step = '1';
    km.inputMode = 'numeric';
    km.setAttribute('aria-describedby', errorIdOf('km'));
    const kmError = document.createElement('p');
    kmError.className = 'field-error';
    kmError.id = errorIdOf('km');
    kmError.dataset.errorFor = 'km';
    kmField.append(kmLabel, km, kmError);

    const litersField = document.createElement('label');
    litersField.className = 'field';
    const litersLabel = document.createElement('span');
    litersLabel.textContent = 'Litros';
    const liters = document.createElement('input');
    liters.type = 'number';
    liters.className = 'refuel-liters';
    liters.min = '0';
    liters.step = '0.01';
    liters.inputMode = 'decimal';
    liters.setAttribute('aria-describedby', errorIdOf('liters'));
    const litersError = document.createElement('p');
    litersError.className = 'field-error';
    litersError.id = errorIdOf('liters');
    litersError.dataset.errorFor = 'liters';
    litersField.append(litersLabel, liters, litersError);

    const errorRegion = document.createElement('p');
    errorRegion.className = 'refuel-error';
    errorRegion.setAttribute('role', 'alert');
    errorRegion.hidden = true;

    const submit = document.createElement('button');
    submit.type = 'button';
    submit.className = 'refuel-submit';
    submit.textContent = 'Guardar repostaje';
    this.listen(submit, 'click', () => this.#submit());

    this.append(dateField, truckField, kmField, litersField, errorRegion, submit);
  }

  #clearFieldErrors(): void {
    for (const target of this.querySelectorAll<HTMLElement>('.field-error')) {
      target.textContent = '';
    }
    for (const field of this.querySelectorAll<HTMLInputElement>('input')) {
      field.removeAttribute('aria-invalid');
    }
  }

  #setFieldErrors(errors: RefuelFieldErrors): void {
    for (const [key, message] of Object.entries(errors)) {
      if (message === undefined) continue;
      const target = this.querySelector<HTMLElement>(`.field-error[data-error-for="${key}"]`);
      if (target !== null) target.textContent = message;
      const input =
        key === 'truckId'
          ? this.querySelector<HTMLInputElement>('bp-select-search[data-role="truck"] input')
          : this.querySelector<HTMLInputElement>(`input.${CSS.escape(fieldClassOf(key))}`);
      if (input !== null) input.setAttribute('aria-invalid', 'true');
    }
  }

  #submit(): void {
    this.clearError();
    this.#clearFieldErrors();
    const values = this.values;
    const errors = validateRefuel(values);
    if (Object.entries(errors).length > 0) {
      this.#setFieldErrors(errors);
      return;
    }
    const input = buildRefuelInput(values);
    this.dispatchEvent(
      new CustomEvent<BpRefuelFormSubmitDetail>('refuel-submit', {
        detail: { input },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

const fieldClassOf = (key: string): string =>
  key === 'refuelDate' ? 'refuel-date' : key === 'km' ? 'refuel-km' : 'refuel-liters';

customElements.define(TAG, BpRefuelForm);

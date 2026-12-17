/**
 * bp-refuel-home: repostajes orchestration (T-220): hosts `bp-refuel-form`,
 * posts through the typed refuel API (`POST /api/v1/refuels`, driver own)
 * and reports typed errors (ApiError code + detail, offline message) in an
 * `aria-live`/`role=alert` region. The api and driver context are
 * injectable for tests and hosts.
 */
import { BaseElement } from '../../core/base-element.js';
import './bp-refuel-form.js';
import type { BpRefuelForm, BpRefuelFormSubmitDetail } from './bp-refuel-form.js';
import type { RefuelApi } from './refuel-api.js';
import { createRefuelApi } from './refuel-api.js';
import { orderedTrucks, type DriverContext } from '../publish/publish-model.js';
import { ApiError, ApiNetworkError } from '../../api/errors.js';

const TAG = 'bp-refuel-home';

const STYLE = `
bp-refuel-home { display: block; }
bp-refuel-home h3 { margin: 4px 0 8px; font-size: 1rem; }
bp-refuel-home .refuel-status { margin: 10px 0 0; font-size: 0.875rem; color: var(--muted); min-height: 1.2em; }
`;

export class BpRefuelHome extends BaseElement {
  #api: RefuelApi | null = null;
  #context: DriverContext = {};
  #built = false;

  static get is(): string {
    return TAG;
  }

  /** Typed refuel api; defaults to the same-origin wrapper. */
  set api(value: RefuelApi) {
    this.#api = value;
  }

  /** Driver context (trucks + default truck); default truck stays first. */
  set context(value: DriverContext) {
    this.#context = value;
    const form = this.querySelector('bp-refuel-form') as BpRefuelForm | null;
    if (form !== null) form.trucks = orderedTrucks(this.#context);
  }

  get context(): DriverContext {
    return this.#context;
  }

  override connectedCallback(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    if (!this.#built) {
      const heading = document.createElement('h3');
      heading.textContent = 'Repostajes';
      const form = document.createElement('bp-refuel-form') as BpRefuelForm;
      const status = document.createElement('p');
      status.className = 'refuel-status';
      status.setAttribute('aria-live', 'polite');
      this.listen(form, 'refuel-submit', (event) => {
        void this.#save(event as CustomEvent<BpRefuelFormSubmitDetail>);
      });
      this.append(heading, form, status);
      // After the append: the form builds its fields in connectedCallback.
      form.trucks = orderedTrucks(this.#context);
      this.#built = true;
    }
    super.connectedCallback();
  }

  async #save(event: CustomEvent<BpRefuelFormSubmitDetail>): Promise<void> {
    const form = this.querySelector('bp-refuel-form') as BpRefuelForm | null;
    if (form === null) return;
    const api = this.#api ?? createRefuelApi();
    const status = this.querySelector('.refuel-status');
    try {
      await api.createRefuel(event.detail.input);
      form.reportSaved();
      if (status !== null) status.textContent = 'Repostaje guardado.';
    } catch (cause: unknown) {
      form.reportSaved();
      if (cause instanceof ApiNetworkError) {
        form.showError('Sin conexión: no se pudo guardar el repostaje.');
        return;
      }
      if (cause instanceof ApiError) {
        const detail = cause.detail ?? cause.message;
        form.showError(`${detail} (${cause.code})`);
        return;
      }
      form.showError(cause instanceof Error ? cause.message : 'Error desconocido.');
    }
  }
}

customElements.define(TAG, BpRefuelHome);

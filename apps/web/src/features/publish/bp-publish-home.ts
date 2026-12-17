/**
 * bp-publish-home: the RFC §4.1 F3 «publicar viaje» flow (T-220), wired
 * from `bp-wizard` + `bp-select-search` + `bp-type-picker` and the T-106
 * outbox/sync stack. Light DOM orchestration like `bp-route-home`: state
 * goes down as properties, user input comes back as events.
 *
 * Flow rules (FR-D7):
 * - Step 1: date (defaults to today), truck (the driver default is the
 *   first option of the searchable select) and initial km.
 * - Step 2: client (only when the driver serves more than one), stores and
 *   load types — finishing this step opens the trip and sends it.
 * - Closing asks the final km, then whether to open another trip (prefilled
 *   with the final km) or finish.
 *
 * Opening/closing are enqueued in the outbox as `trip.create`/`trip.close`
 * mutations with UUIDv7 ids and flushed through the sync engine; when the
 * device is offline the mutation stays queued and the status says so.
 * Driver context (trucks/clients/defaults) arrives as the `context`
 * property because `/api/v1/me` does not expose it yet; deps (outbox, sync,
 * store loader) are injectable for tests.
 */
import { BaseElement } from '../../core/base-element.js';
import './bp-wizard.js';
import './bp-select-search.js';
import '../route/bp-type-picker.js';
import type { BpWizard, BpWizardEventDetail } from './bp-wizard.js';
import type { BpSelectSearch } from './bp-select-search.js';
import type { BpTypePicker } from '../route/bp-type-picker.js';
import {
  buildCloseEnqueue,
  buildCreateTrip,
  initialDraft,
  needsClientSelector,
  orderedTrucks,
  validateKmEnd,
  validateStep1,
  validateStep2,
  type DriverContext,
  type PublishDraft,
  type PublishFieldErrors,
  type StoreOption,
} from './publish-model.js';
import type { FlushResult } from '../../sync/sync-engine.js';
import type { Outbox } from '../../sync/outbox.js';
import { createOutbox } from '../../sync/outbox.js';
import { createSyncEngine } from '../../sync/sync-engine.js';
import { createApiClient } from '../../api/client.js';
import type { Store } from '@buskplu/schema';

const TAG = 'bp-publish-home';

export interface OpenTripInfo {
  readonly id: string;
  readonly kmStart: number;
  readonly label: string;
}

/** Flushing port: the real engine or a test double. */
export interface PublishSyncPort {
  flush(options?: { readonly force?: boolean }): Promise<FlushResult>;
}

export interface PublishFlowDeps {
  readonly outbox?: Outbox;
  readonly sync?: PublishSyncPort;
  /** Loads the store options of step 2 (UUID ids from `GET /api/v1/stores`). */
  readonly loadStores?: () => Promise<readonly StoreOption[]>;
  readonly now?: () => number;
}

const STYLE = `
bp-publish-home { display: block; }
bp-publish-home h3 { margin: 4px 0 8px; font-size: 1rem; }
bp-publish-home .pub-entries { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
bp-publish-home button {
  min-height: 44px; min-width: 44px; padding: 10px 16px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650; font-size: 0.875rem;
}
bp-publish-home button.primary { background: var(--accent-soft); border-color: var(--accent-text); color: var(--accent-text); }
bp-publish-home button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-publish-home .pub-status { margin: 10px 0; font-size: 0.875rem; color: var(--muted); min-height: 1.2em; }
bp-publish-home .field { display: block; margin-bottom: 10px; }
bp-publish-home .field > span { display: block; margin-bottom: 4px; font-size: 0.875rem; font-weight: 650; }
bp-publish-home .field input {
  box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--text); font: inherit; font-size: 0.875rem;
}
bp-publish-home .field input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-publish-home .field-error { margin: 4px 0 0; font-size: 0.875rem; color: var(--danger); }
bp-publish-home .pub-stops { margin: 8px 0; padding-left: 20px; font-size: 0.875rem; }
bp-publish-home .pub-stops button { min-height: 44px; min-width: 44px; padding: 4px 10px; }
`;

const defaultStoresLoader = async (): Promise<readonly StoreOption[]> => {
  try {
    const api = createApiClient();
    const { data } = await api.listStores();
    const stores: readonly Store[] = data ?? [];
    return stores
      .filter((store) => store.active)
      .map((store) => ({
        value: store.id,
        label: store.city === null ? store.name : `${store.name}: ${store.city}`,
      }));
  } catch {
    return [];
  }
};

export class BpPublishHome extends BaseElement {
  #context: DriverContext = {};
  #draft: PublishDraft | null = null;
  #deps: PublishFlowDeps | null = null;
  #outbox: Outbox | null = null;
  #sync: PublishSyncPort | null = null;
  #now: () => number = () => Date.now();
  #loadStores: () => Promise<readonly StoreOption[]> = defaultStoresLoader;
  #stores: readonly StoreOption[] = [];
  #openTrip: OpenTripInfo | null = null;
  #lastKmEnd: number | null = null;
  #built = false;

  static get is(): string {
    return TAG;
  }

  /** Driver context: trucks, clients, defaults. */
  set context(value: DriverContext) {
    this.#context = value;
    this.#draft = null; // recompute defaults for a new context
  }

  get context(): DriverContext {
    return this.#context;
  }

  /** Injectable outbox/sync/store-loader (tests); defaults built lazily. */
  set deps(value: PublishFlowDeps) {
    this.#deps = value;
  }

  get openTrip(): OpenTripInfo | null {
    return this.#openTrip;
  }

  override connectedCallback(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    if (!this.#built) {
      this.#outbox = this.#deps?.outbox ?? createOutbox();
      this.#sync = this.#deps?.sync ?? createSyncEngine({ api: createApiClient() });
      this.#loadStores = this.#deps?.loadStores ?? defaultStoresLoader;
      this.#now = this.#deps?.now ?? (() => Date.now());
      this.#build();
      this.#built = true;
      void this.#hydrateStores();
    }
    super.connectedCallback();
  }

  async #hydrateStores(): Promise<void> {
    this.#stores = await this.#loadStores();
    this.#syncStoreSelect();
  }

  #build(): void {
    const heading = document.createElement('h3');
    heading.textContent = 'Publicar viaje';

    const entries = document.createElement('div');
    entries.className = 'pub-entries';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'open-entry';
    open.textContent = 'Publicar viaje';
    this.listen(open, 'click', () => this.#openWizard());
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'close-entry';
    close.hidden = true;
    close.textContent = 'Cerrar viaje';
    this.listen(close, 'click', () => this.#showCloseFlow());
    entries.append(open, close);

    const wizard = document.createElement('bp-wizard') as BpWizard;
    wizard.hidden = true;
    wizard.setAttribute(
      'steps',
      JSON.stringify([
        { id: 'base', title: 'Fecha, camión y km iniciales' },
        { id: 'stops', title: 'Tiendas y tipos de carga' },
      ]),
    );
    this.listen(wizard, 'next', (event) => this.#onNext(event as CustomEvent<BpWizardEventDetail>));
    this.listen(wizard, 'finish', (event) =>
      this.#onFinish(event as CustomEvent<BpWizardEventDetail>),
    );
    this.listen(wizard, 'back', () => this.#onBack());

    const status = document.createElement('p');
    status.className = 'pub-status';
    status.setAttribute('aria-live', 'polite');

    const closeFlow = document.createElement('div');
    closeFlow.className = 'close-flow';
    closeFlow.hidden = true;
    const kmEndField = document.createElement('label');
    kmEndField.className = 'field';
    const kmEndLabel = document.createElement('span');
    kmEndLabel.textContent = 'Km finales';
    const kmEnd = document.createElement('input');
    kmEnd.type = 'number';
    kmEnd.className = 'close-km';
    kmEnd.min = '0';
    kmEnd.step = '1';
    kmEnd.inputMode = 'numeric';
    kmEndField.append(kmEndLabel, kmEnd);
    const kmEndError = document.createElement('p');
    kmEndError.className = 'field-error';
    kmEndError.dataset.errorFor = 'kmEnd';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'close-confirm primary';
    confirm.textContent = 'Cerrar viaje';
    this.listen(confirm, 'click', () => void this.#closeTrip());
    closeFlow.append(kmEndField, kmEndError, confirm);

    const afterClose = document.createElement('div');
    afterClose.className = 'after-close';
    afterClose.hidden = true;
    const question = document.createElement('p');
    question.className = 'after-question';
    question.textContent = '¿Abrir otro viaje o finalizar?';
    const openAnother = document.createElement('button');
    openAnother.type = 'button';
    openAnother.className = 'after-open';
    openAnother.textContent = 'Abrir otro viaje';
    this.listen(openAnother, 'click', () => this.#openAnother());
    const finish = document.createElement('button');
    finish.type = 'button';
    finish.className = 'after-finish';
    finish.textContent = 'Finalizar';
    this.listen(finish, 'click', () => this.#finishAll());
    afterClose.append(question, openAnother, finish);

    this.append(heading, entries, wizard, status, closeFlow, afterClose);
  }

  #draftOrDefault(): PublishDraft {
    if (this.#draft === null) this.#draft = initialDraft(this.#context, this.#now());
    return this.#draft;
  }

  #wizard(): BpWizard {
    const wizard = this.querySelector<HTMLElement>('bp-wizard');
    if (wizard === null) throw new Error('bp-publish-home: wizard missing');
    return wizard as BpWizard;
  }

  #status(): HTMLElement {
    const status = this.querySelector<HTMLElement>('.pub-status');
    if (status === null) throw new Error('bp-publish-home: status missing');
    return status;
  }

  #say(message: string): void {
    this.#status().textContent = message;
  }

  #setFieldError(key: keyof PublishFieldErrors, message: string): void {
    const target = this.querySelector<HTMLElement>(`.field-error[data-error-for="${key}"]`);
    if (target !== null) target.textContent = message;
  }

  #clearFieldErrors(): void {
    for (const target of this.querySelectorAll<HTMLElement>('.field-error')) {
      target.textContent = '';
    }
  }

  // --- step 1 / step 2 bodies ------------------------------------------------

  #renderStepBase(): void {
    const body = this.#wizard().body;
    body.replaceChildren();
    const draft = this.#draftOrDefault();

    const dateField = document.createElement('label');
    dateField.className = 'field';
    const dateLabel = document.createElement('span');
    dateLabel.textContent = 'Fecha';
    const date = document.createElement('input');
    date.type = 'date';
    date.className = 'pub-date';
    date.value = draft.tripDate;
    const dateError = document.createElement('p');
    dateError.className = 'field-error';
    dateError.dataset.errorFor = 'tripDate';
    dateField.append(dateLabel, date, dateError);

    const truckField = document.createElement('div');
    truckField.className = 'field';
    const truckLabel = document.createElement('span');
    truckLabel.textContent = 'Camión';
    const truckSelect = document.createElement('bp-select-search') as BpSelectSearch;
    truckSelect.setAttribute('label', 'Camión');
    truckSelect.setAttribute(
      'options',
      JSON.stringify(
        orderedTrucks(this.#context).map((truck) => ({ value: truck.id, label: truck.label })),
      ),
    );
    if (draft.truckId !== null) truckSelect.value = draft.truckId;
    const truckError = document.createElement('p');
    truckError.className = 'field-error';
    truckError.dataset.errorFor = 'truckId';
    truckField.append(truckLabel, truckSelect, truckError);

    const kmField = document.createElement('label');
    kmField.className = 'field';
    const kmLabel = document.createElement('span');
    kmLabel.textContent = 'Km iniciales';
    const km = document.createElement('input');
    km.type = 'number';
    km.className = 'pub-km';
    km.min = '0';
    km.step = '1';
    km.inputMode = 'numeric';
    if (draft.kmStart !== null) km.value = String(draft.kmStart);
    const kmError = document.createElement('p');
    kmError.className = 'field-error';
    kmError.dataset.errorFor = 'kmStart';
    kmField.append(kmLabel, km, kmError);

    body.append(dateField, truckField, kmField);
  }

  #renderStepStops(): void {
    const body = this.#wizard().body;
    body.replaceChildren();
    const draft = this.#draftOrDefault();

    if (needsClientSelector(this.#context)) {
      const clientField = document.createElement('div');
      clientField.className = 'field';
      const clientLabel = document.createElement('span');
      clientLabel.textContent = 'Cliente';
      const clientSelect = document.createElement('bp-select-search') as BpSelectSearch;
      clientSelect.setAttribute('label', 'Cliente');
      clientSelect.setAttribute(
        'options',
        JSON.stringify(
          (this.#context.clients ?? []).map((client) => ({ value: client.id, label: client.name })),
        ),
      );
      if (draft.clientId !== null) clientSelect.value = draft.clientId;
      clientSelect.dataset.role = 'client';
      const clientError = document.createElement('p');
      clientError.className = 'field-error';
      clientError.dataset.errorFor = 'clientId';
      clientField.append(clientLabel, clientSelect, clientError);
      body.append(clientField);
    }

    const storeField = document.createElement('div');
    storeField.className = 'field';
    const storeLabel = document.createElement('span');
    storeLabel.textContent = 'Tienda';
    const storeSelect = document.createElement('bp-select-search') as BpSelectSearch;
    storeSelect.setAttribute('label', 'Tienda');
    storeSelect.setAttribute('options', JSON.stringify(this.#stores));
    storeSelect.dataset.role = 'store';
    storeField.append(storeLabel, storeSelect);

    const typesField = document.createElement('div');
    typesField.className = 'field';
    const typesLabel = document.createElement('span');
    typesLabel.textContent = 'Tipos de carga';
    const picker = document.createElement('bp-type-picker') as BpTypePicker;
    typesField.append(typesLabel, picker);

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'add-stop';
    add.textContent = 'Añadir parada';
    this.listen(add, 'click', () => {
      const storeValue = storeSelect.value;
      const types = picker.types;
      const errors =
        storeValue === '' || types.length === 0
          ? { stops: 'Elige la tienda y al menos un tipo de carga.' }
          : {};
      this.#clearFieldErrors();
      if ('stops' in errors && errors.stops !== undefined) {
        this.#setFieldError('stops', errors.stops);
        return;
      }
      const stops = [...this.#draftOrDefault().stops, { storeId: storeValue, types }];
      this.#draft = { ...this.#draftOrDefault(), stops };
      storeSelect.clear();
      picker.types = [];
      this.#renderStopList();
    });

    const stopsError = document.createElement('p');
    stopsError.className = 'field-error';
    stopsError.dataset.errorFor = 'stops';

    const stopsList = document.createElement('ul');
    stopsList.className = 'pub-stops';

    body.append(storeField, typesField, add, stopsError, stopsList);
    this.#renderStopList();
  }

  #renderStopList(): void {
    const list = this.querySelector('.pub-stops');
    if (list === null) return;
    list.replaceChildren();
    for (const [index, stop] of this.#draftOrDefault().stops.entries()) {
      const item = document.createElement('li');
      const label =
        this.#stores.find((store) => store.value === stop.storeId)?.label ?? stop.storeId;
      item.textContent = `${label} · ${stop.types.join(' ')}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Quitar';
      remove.setAttribute('aria-label', `Quitar parada ${label}`);
      this.listen(remove, 'click', () => {
        const draft = this.#draftOrDefault();
        this.#draft = { ...draft, stops: draft.stops.filter((_, i) => i !== index) };
        this.#renderStopList();
      });
      item.append(remove);
      list.append(item);
    }
  }

  #syncStoreSelect(): void {
    const storeSelect = this.querySelector<BpSelectSearch>('bp-select-search[data-role="store"]');
    if (storeSelect === null) return;
    storeSelect.setAttribute('options', JSON.stringify(this.#stores));
  }

  // --- wizard events ----------------------------------------------------------

  #readStepBase(): void {
    const date = this.#wizard().querySelector<HTMLInputElement>('input.pub-date');
    const truck = this.#wizard().querySelector<BpSelectSearch>('bp-select-search:not([data-role])');
    const km = this.#wizard().querySelector<HTMLInputElement>('input.pub-km');
    const draft = this.#draftOrDefault();
    const truckValue = truck?.value ?? '';
    const kmValue = km?.value === undefined || km.value === '' ? null : Number(km.value);
    this.#draft = {
      ...draft,
      tripDate: date?.value ?? draft.tripDate,
      truckId: truckValue === '' ? null : truckValue,
      kmStart: kmValue !== null && Number.isFinite(kmValue) ? kmValue : null,
    };
  }

  #readStepStops(): void {
    const draft = this.#draftOrDefault();
    const client = this.#wizard().querySelector<BpSelectSearch>(
      'bp-select-search[data-role="client"]',
    );
    this.#draft = { ...draft, clientId: client === null ? draft.clientId : client.value || null };
  }

  #openWizard(): void {
    this.#draft = null;
    this.#clearFieldErrors();
    const wizard = this.#wizard();
    wizard.hidden = false;
    wizard.reset();
    this.#renderStepBase();
    this.#say('');
  }

  #onNext(event: CustomEvent<BpWizardEventDetail>): void {
    // Step 0 → 1: validate step 1; the wizard only advances when not cancelled.
    if (event.detail.index === 0) {
      this.#readStepBase();
      this.#clearFieldErrors();
      const errors = validateStep1(this.#draftOrDefault());
      const failed = Object.entries(errors).length > 0;
      for (const [key, message] of Object.entries(errors)) {
        this.#setFieldError(key as keyof PublishFieldErrors, message);
      }
      if (failed) {
        event.preventDefault();
        this.#say('Revisa los datos del paso 1.');
        return;
      }
      this.#renderStepStops();
      return;
    }
    // Step 1 (last) → finish is validated in #onFinish.
  }

  #onBack(): void {
    this.#readStepStops();
    this.#renderStepBase();
  }

  async #onFinish(event: CustomEvent<BpWizardEventDetail>): Promise<void> {
    if (event.detail.index !== 1) return;
    this.#readStepStops();
    this.#clearFieldErrors();
    const draft = this.#draftOrDefault();
    const errors = validateStep2(draft, this.#context);
    const failed = Object.entries(errors).length > 0;
    for (const [key, message] of Object.entries(errors)) {
      this.#setFieldError(key as keyof PublishFieldErrors, message);
    }
    if (failed) {
      event.preventDefault();
      this.#say('Revisa las paradas del viaje.');
      return;
    }

    const plan = buildCreateTrip(draft);
    try {
      await this.#outbox?.enqueue(plan.enqueue);
    } catch (cause: unknown) {
      this.#say(cause instanceof Error ? cause.message : 'No se pudo encolar el viaje.');
      event.preventDefault();
      return;
    }
    const flush = await this.#flush();
    this.#openTrip = {
      id: plan.tripId,
      kmStart: draft.kmStart ?? 0,
      label: `${draft.tripDate} · ${this.#truckLabelOf(draft.truckId)}`,
    };
    this.#afterOpened(flush);
    this.dispatchEvent(
      new CustomEvent<{ tripId: string; kmStart: number }>('trip-opened', {
        detail: { tripId: plan.tripId, kmStart: this.#openTrip.kmStart },
        bubbles: true,
        composed: true,
      }),
    );
    this.#draft = null;
    this.#wizard().hidden = true;
    this.#wizard().body.replaceChildren(); // clear the step bodies of the sent trip
    const closeEntry = this.querySelector<HTMLButtonElement>('.close-entry');
    if (closeEntry !== null) closeEntry.hidden = false;
  }

  #truckLabelOf(truckId: string | null): string {
    return orderedTrucks(this.#context).find((truck) => truck.id === truckId)?.label ?? '';
  }

  // --- close flow -------------------------------------------------------------

  #showCloseFlow(): void {
    const closeFlow = this.querySelector<HTMLElement>('.close-flow');
    if (closeFlow === null || this.#openTrip === null) return;
    closeFlow.hidden = false;
    this.#clearFieldErrors();
  }

  async #closeTrip(): Promise<void> {
    if (this.#openTrip === null) return;
    const kmEndInput = this.querySelector<HTMLInputElement>('input.close-km');
    const kmEnd =
      kmEndInput?.value === undefined || kmEndInput.value === '' ? null : Number(kmEndInput.value);
    this.#clearFieldErrors();
    const error = validateKmEnd(kmEnd, this.#openTrip.kmStart);
    if (error !== null) {
      this.#setFieldError('kmEnd', error);
      return;
    }
    // Narrowing for the compiler: validateKmEnd already rejected null.
    if (kmEnd === null) return;
    const enqueue = buildCloseEnqueue(this.#openTrip.id, kmEnd);
    try {
      await this.#outbox?.enqueue(enqueue);
    } catch (cause: unknown) {
      this.#say(cause instanceof Error ? cause.message : 'No se pudo encolar el cierre.');
      return;
    }
    const flush = await this.#flush();
    const tripId = this.#openTrip.id;
    this.#lastKmEnd = kmEnd;
    this.#openTrip = null;
    const closeFlow = this.querySelector<HTMLElement>('.close-flow');
    if (closeFlow !== null) {
      closeFlow.hidden = true;
      const input = closeFlow.querySelector<HTMLInputElement>('input.close-km');
      if (input !== null) input.value = '';
    }
    const closeEntry = this.querySelector<HTMLButtonElement>('.close-entry');
    if (closeEntry !== null) closeEntry.hidden = true;
    const afterClose = this.querySelector<HTMLElement>('.after-close');
    if (afterClose !== null) afterClose.hidden = false;
    if (flush?.kind === 'flushed') this.#say('Viaje cerrado y enviado.');
    else if (flush?.kind === 'offline' || flush?.kind === 'failed') {
      this.#say('Sin conexión: el cierre quedó en la cola y se enviará al reconectar.');
    }
    this.dispatchEvent(
      new CustomEvent<{ tripId: string; kmEnd: number }>('trip-closed', {
        detail: { tripId, kmEnd },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #openAnother(): void {
    const afterClose = this.querySelector<HTMLElement>('.after-close');
    if (afterClose !== null) afterClose.hidden = true;
    this.#draft = null;
    const wizard = this.#wizard();
    wizard.hidden = false;
    wizard.reset();
    this.#renderStepBase();
    // The new trip continues from the km the previous one ended at.
    if (this.#lastKmEnd !== null) {
      const km = this.#wizard().querySelector<HTMLInputElement>('input.pub-km');
      if (km !== null) km.value = String(this.#lastKmEnd);
    }
    this.#say('');
  }

  #finishAll(): void {
    const afterClose = this.querySelector<HTMLElement>('.after-close');
    if (afterClose !== null) afterClose.hidden = true;
    this.#lastKmEnd = null;
    this.#draft = null;
    this.#say('');
  }

  // --- outbox flush messaging -------------------------------------------------

  async #flush(): Promise<FlushResult | null> {
    if (this.#sync === null) return null;
    try {
      return await this.#sync.flush({ force: true });
    } catch {
      return null;
    }
  }

  #afterOpened(flush: FlushResult | null): void {
    switch (flush?.kind) {
      case 'flushed':
        if (flush.conflicts.length > 0) {
          this.#say(
            `Viaje abierto, pero el servidor avisó de un conflicto: ${flush.conflicts[0]?.detail ?? 'conflicto de versión'}.`,
          );
          return;
        }
        if (flush.rejected.length > 0) {
          this.#say(
            `Viaje abierto en cola, pero el servidor rechazó el envío: ${flush.rejected[0]?.detail ?? 'motivo desconocido'}.`,
          );
          return;
        }
        this.#say('Viaje abierto y enviado.');
        return;
      case 'offline':
        this.#say('Sin conexión: el viaje quedó en la cola y se enviará al reconectar.');
        return;
      case 'failed':
        this.#say(`Sin conexión: el viaje quedó en la cola (${flush.error.message}).`);
        return;
      default:
        this.#say('Viaje abierto y en la cola de envío.');
    }
  }
}

customElements.define(TAG, BpPublishHome);

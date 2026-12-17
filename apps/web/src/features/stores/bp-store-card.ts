/**
 * bp-store-card: one PlusFresc shop (TDD §5.2, RFC FR-D1).
 * Inputs: `store` (StaticStore property), `is-apple-platform` attribute.
 * Output: `copy` event with the shop coordinates (the `add` event lands
 * with the Mi Ruta trip integration in T-022).
 * Parity with legacy/BuskPlu_v11.html: real `tel:` call link, map link
 * (Apple Maps on iOS, Google Maps elsewhere), "Más datos" collapsible
 * with Wi-Fi status and copyable coordinates. Shadow DOM for presentation;
 * touch targets ≥ 44 px, text ≥ 12 px, every state carried by text.
 */

import { BaseElement } from '../../core/base-element.js';
import { formatPhone, splitAddress, titleCase } from './address-format.js';
import { mapsUrl, telHref } from './maps-url.js';
import type { StaticStore } from './stores-data.js';

const TAG = 'bp-store-card';

export interface BpStoreCardCopyDetail {
  readonly lat: number;
  readonly lng: number;
  readonly text: string;
}

const STYLE = `
:host { display: block; }
.card {
  display: grid; gap: 8px; padding: var(--pad);
  background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--r-m);
}
.id {
  font: 600 0.75rem/1.4 var(--mono); color: var(--accent-text);
  background: var(--accent-soft); border-radius: var(--r-s); padding: 2px 8px;
  justify-self: start;
}
.name { font-size: 1.05rem; font-weight: 650; }
.city { color: var(--muted); font-size: 0.875rem; }
.addr { color: var(--muted); font-size: 0.875rem; }
.hours { font-size: 0.875rem; color: var(--text); }
.hours .hours-label { color: var(--muted); font-size: 0.75rem; margin-right: 6px; }
.extra summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600; }
.meta { display: flex; flex-wrap: wrap; gap: var(--gap); align-items: center; padding-bottom: 6px; }
.wifi { font-size: 0.75rem; color: var(--muted); border: 1px solid var(--line); border-radius: var(--r-s); padding: 2px 8px; }
.coords {
  min-height: 44px; padding: 6px 10px; border: 1px solid var(--line);
  border-radius: var(--r-s); background: none; color: var(--accent-text);
  font: 600 0.75rem/1.4 var(--mono);
}
.coords:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
.actions { display: flex; gap: var(--gap); flex-wrap: wrap; }
.actions a {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 44px; min-width: 44px; padding: 10px 16px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  color: var(--text); font-weight: 600; text-decoration: none;
}
.actions a.call { background: var(--accent); color: var(--on-accent); border-color: transparent; }
.actions a:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

/** Structural validation boundary for the `store` property input. */
const toStaticStore = (value: unknown): StaticStore | null => {
  if (value === null || typeof value !== 'object') return null;
  const candidate = value as Partial<StaticStore>;
  if (typeof candidate.shopId !== 'string' || candidate.shopId === '') return null;
  if (typeof candidate.name !== 'string' || candidate.name === '') return null;
  if (typeof candidate.address !== 'string') return null;
  if (typeof candidate.lat !== 'number' || typeof candidate.lng !== 'number') return null;
  if (typeof candidate.hasWifi !== 'boolean') return null;
  return {
    shopId: candidate.shopId,
    name: candidate.name,
    address: candidate.address,
    lat: candidate.lat,
    lng: candidate.lng,
    hasWifi: candidate.hasWifi,
    phone: typeof candidate.phone === 'string' ? candidate.phone : '',
    opening: typeof candidate.opening === 'string' ? candidate.opening : '',
  };
};

const displayName = (name: string): string =>
  titleCase(name.replace(/^plusfr[eé]sc:\s*/i, ''), true);

export class BpStoreCard extends BaseElement {
  // `is-apple-platform` is intentionally NOT an observed attribute:
  // BaseElement's string reflection would turn `false` into the attribute
  // "false". The accessors below own the boolean semantics instead.

  #store: StaticStore | null = null;

  static get is(): string {
    return TAG;
  }

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.append(style);
  }

  get store(): StaticStore | null {
    return this.#store;
  }

  set store(value: unknown) {
    const next = toStaticStore(value);
    if (next === null && this.#store === null) return;
    if (next !== null && this.#store !== null && next.shopId === this.#store.shopId) return;
    this.#store = next;
    this.requestRender();
  }

  // `isApplePlatform` is a plain boolean property backed by the
  // `is-apple-platform` attribute for declarative host usage.
  get isApplePlatform(): boolean {
    return this.hasAttribute('is-apple-platform');
  }

  set isApplePlatform(value: boolean) {
    if (value === this.isApplePlatform) return;
    if (value) this.setAttribute('is-apple-platform', '');
    else this.removeAttribute('is-apple-platform');
    this.requestRender();
  }

  override render(): void {
    const root = this.shadowRoot;
    if (!root) return;
    for (const node of [...root.childNodes]) {
      if (!(node instanceof HTMLStyleElement)) node.remove();
    }
    const store = this.#store;
    if (!store) return;

    const card = document.createElement('article');
    card.className = 'card';

    const id = document.createElement('span');
    id.className = 'id';
    id.textContent = store.shopId;

    const name = document.createElement('h3');
    name.className = 'name';
    name.textContent = displayName(store.name);

    const city = document.createElement('p');
    city.className = 'city';
    city.textContent = splitAddress(store.address).city;

    const addr = document.createElement('p');
    addr.className = 'addr';
    addr.textContent = splitAddress(store.address).street;

    card.append(id, name, city, addr);

    if (store.opening.trim() !== '') {
      const hours = document.createElement('p');
      hours.className = 'hours';
      const label = document.createElement('span');
      label.className = 'hours-label';
      label.textContent = 'Horario';
      const value = document.createElement('span');
      value.textContent = store.opening.trim();
      hours.title = store.opening.trim();
      hours.append(label, value);
      card.append(hours);
    }

    card.append(this.#buildExtra(store), this.#buildActions(store));
    root.append(card);
  }

  #buildExtra(store: StaticStore): HTMLDetailsElement {
    const details = document.createElement('details');
    details.className = 'extra';
    const summary = document.createElement('summary');
    summary.textContent = 'Más datos';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const wifi = document.createElement('span');
    wifi.className = 'wifi';
    wifi.textContent = store.hasWifi ? 'Wi-Fi' : 'Sin Wi-Fi';
    const coords = document.createElement('button');
    coords.type = 'button';
    coords.className = 'coords';
    const coordsText = `${store.lat}, ${store.lng}`;
    coords.textContent = coordsText;
    coords.title = 'Copiar coordenadas';
    coords.setAttribute('aria-label', `Copiar coordenadas ${coordsText}`);
    this.listen(coords, 'click', () => {
      this.dispatchEvent(
        new CustomEvent<BpStoreCardCopyDetail>('copy', {
          detail: { lat: store.lat, lng: store.lng, text: coordsText },
          bubbles: true,
          composed: true,
        }),
      );
    });
    meta.append(wifi, coords);
    details.append(summary, meta);
    return details;
  }

  #buildActions(store: StaticStore): HTMLElement {
    const actions = document.createElement('div');
    actions.className = 'actions';
    const shopLabel = store.name.trim();
    if (store.phone.trim() !== '') {
      const call = document.createElement('a');
      call.className = 'call';
      call.href = telHref(store.phone);
      call.setAttribute('aria-label', `Llamar al ${formatPhone(store.phone)}`);
      call.textContent = 'Llamar';
      actions.append(call);
    }
    const map = document.createElement('a');
    map.className = 'map';
    map.href = mapsUrl(store.lat, store.lng, this.isApplePlatform);
    map.setAttribute('aria-label', `Cómo llegar a ${shopLabel}`);
    map.textContent = 'Cómo llegar';
    if (!this.isApplePlatform) {
      map.setAttribute('target', '_blank');
      map.setAttribute('rel', 'noopener noreferrer');
    }
    actions.append(map);
    return actions;
  }
}

customElements.define(TAG, BpStoreCard);

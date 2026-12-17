/**
 * bp-store-list: store search over the static catalog (TDD §5.2, RFC FR-D1).
 * Light DOM because it hosts a form control (the search input); all styles
 * are namespaced under `bp-store-list` so they cannot leak. Renders one
 * `bp-store-card` per shop and toggles visibility when filtering, keeping
 * catalog order. Announces result counts through a polite live region and
 * shows an empty state when nothing matches.
 */

import { BaseElement } from '../../core/base-element.js';
import { isAppleLikePlatform } from './maps-url.js';
import { searchStores } from './store-search.js';
import { STORES, type StaticStore } from './stores-data.js';
import './bp-store-card.js';
import type { BpStoreCard } from './bp-store-card.js';

const TAG = 'bp-store-list';
const SEARCH_ID = 'bp-store-search';

const STYLE = `
bp-store-list { display: block; }
bp-store-list .toolbar { display: flex; gap: var(--gap); align-items: flex-end; }
bp-store-list .search-label { display: grid; gap: 4px; flex: 1; font-weight: 600; font-size: 0.875rem; }
bp-store-list input[type="search"] {
  min-height: 44px; padding: 10px 12px; font: inherit;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface); color: var(--text);
}
bp-store-list input[type="search"]:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-store-list .clear {
  min-height: 44px; min-width: 44px; padding: 10px 14px;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface);
  font: inherit; font-weight: 600;
}
bp-store-list .clear:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-store-list .count { min-height: 24px; color: var(--muted); font-size: 0.875rem; }
bp-store-list .empty { padding: var(--pad); color: var(--muted); font-size: 0.875rem; }
bp-store-list .results { display: grid; gap: var(--gap); list-style: none; padding: 0; margin: 0; }
`;

export class BpStoreList extends BaseElement {
  #built = false;
  #query = '';
  #cards = new Map<string, { readonly item: HTMLLIElement; readonly card: BpStoreCard }>();
  #input: HTMLInputElement | null = null;

  static get is(): string {
    return TAG;
  }

  override connectedCallback(): void {
    if (this.#built) return;
    this.#build();
    this.#built = true;
    super.connectedCallback();
  }

  #build(): void {
    const style = document.createElement('style');
    style.textContent = STYLE;

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const label = document.createElement('label');
    label.className = 'search-label';
    label.htmlFor = SEARCH_ID;
    label.textContent = 'Buscar tienda por nombre, ID o ciudad';
    const input = document.createElement('input');
    input.type = 'search';
    input.id = SEARCH_ID;
    input.placeholder = 'Nombre, ID o ciudad';
    input.autocomplete = 'off';
    input.enterKeyHint = 'search';
    label.append(input);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'clear';
    clear.textContent = 'Borrar';
    clear.setAttribute('aria-label', 'Borrar búsqueda');
    clear.hidden = true;
    toolbar.append(label, clear);
    this.listen(input, 'input', () => {
      this.#query = input.value;
      this.requestRender();
    });
    this.listen(clear, 'click', () => {
      this.#query = '';
      input.value = '';
      this.requestRender();
      input.focus();
    });
    this.#input = input;

    const count = document.createElement('p');
    count.className = 'count';
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');

    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.hidden = true;

    const results = document.createElement('ul');
    results.className = 'results';
    const isApple = isAppleLikePlatform(
      navigator.userAgent,
      navigator.platform ?? '',
      navigator.maxTouchPoints ?? 0,
    );
    for (const store of STORES) this.#appendItem(results, store, isApple);

    this.append(style, toolbar, count, empty, results);
  }

  #appendItem(results: HTMLUListElement, store: StaticStore, isApple: boolean): void {
    const item = document.createElement('li');
    const card = document.createElement('bp-store-card') as BpStoreCard;
    card.store = store;
    card.isApplePlatform = isApple;
    card.hidden = true;
    item.append(card);
    results.append(item);
    this.#cards.set(store.shopId, { item, card });
  }

  override render(): void {
    const results = searchStores(STORES, this.#query);
    const shown = new Set(results.map((store) => store.shopId));
    for (const [shopId, entry] of this.#cards) {
      const { card } = entry;
      card.hidden = !shown.has(shopId);
    }
    const shownCount = results.length;
    const count = this.querySelector<HTMLElement>('.count');
    if (count) {
      count.textContent =
        shownCount === STORES.length
          ? `${STORES.length} tiendas`
          : `${shownCount} ${shownCount === 1 ? 'resultado' : 'resultados'}`;
    }
    const empty = this.querySelector<HTMLElement>('.empty');
    if (empty) {
      empty.hidden = shownCount > 0;
      empty.textContent = `Sin resultados para «${this.#query.trim()}»`;
    }
    const clear = this.querySelector<HTMLButtonElement>('button.clear');
    if (clear) clear.hidden = this.#query.trim() === '';
  }

  /** Current search text (read-only convenience for hosts). */
  get query(): string {
    return this.#query;
  }

  get inputElement(): HTMLInputElement | null {
    return this.#input;
  }
}

customElements.define(TAG, BpStoreList);

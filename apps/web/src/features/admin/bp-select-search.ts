/**
 * bp-select-search: searchable select (TDD §5.2, T-210). Light DOM because
 * it hosts the search input. ARIA combobox/listbox pattern:
 *
 * - input with `role="combobox"`, `aria-expanded`, `aria-controls` and
 *   `aria-activedescendant`;
 * - listbox with `role="option"` children, selected one in `aria-selected`;
 * - keyboard: ↓/↑ move the active option, Enter selects, Escape closes;
 * - clicking (or touching) an option selects it.
 *
 * Emits `change` ({ value, label }) on selection. Options and value are
 * set as properties (JSON attributes also work).
 */

import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-select-search';

export interface BpSelectSearchOption {
  readonly value: string;
  readonly label: string;
}

export interface BpSelectSearchChangeDetail {
  readonly value: string;
  readonly label: string;
}

const STYLE = `
bp-select-search { display: block; }
bp-select-search .bp-select-label { display: grid; gap: 4px; font-weight: 600; font-size: 0.875rem; }
bp-select-search .bp-select-input {
  min-height: 44px; padding: 10px 12px; font: inherit;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface); color: var(--text);
}
bp-select-search .bp-select-input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-select-search .bp-select-listbox {
  margin: 4px 0 0; padding: 0; list-style: none;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface);
  max-height: 240px; overflow-y: auto;
}
bp-select-search [role="option"] {
  display: flex; align-items: center; min-height: 44px; padding: 8px 12px;
  font-size: 0.875rem; color: var(--text); cursor: pointer;
}
bp-select-search [role="option"]:hover { background: var(--accent-soft); }
bp-select-search [role="option"][aria-selected="true"] { font-weight: 600; }
bp-select-search [role="option"]:focus-visible { outline: 2px solid var(--accent-text); outline-offset: -2px; }
bp-select-search .bp-select-none { padding: 8px 12px; font-size: 0.875rem; color: var(--muted); }
`;

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

let instanceCount = 0;

export class BpSelectSearch extends BaseElement {
  #options: readonly BpSelectSearchOption[] = [];
  #value = '';
  #query = '';
  #open = false;
  #activeIndex = -1;
  #built = false;
  readonly #listboxId: string;

  static get is(): string {
    return TAG;
  }

  constructor() {
    super();
    instanceCount += 1;
    this.#listboxId = `${TAG}-listbox-${instanceCount}`;
  }

  get options(): readonly BpSelectSearchOption[] {
    return this.#options;
  }

  set options(value: readonly BpSelectSearchOption[] | null) {
    this.#options = value ?? [];
    this.requestRender();
  }

  get value(): string {
    return this.#value;
  }

  set value(value: string | null) {
    const option = this.#options.find((candidate) => candidate.value === value);
    this.#value = option?.value ?? '';
    if (this.#built) {
      const input = this.querySelector<HTMLInputElement>('input[role="combobox"]');
      if (input) input.value = option?.label ?? '';
    }
    this.requestRender();
  }

  override connectedCallback(): void {
    if (!this.#built) {
      this.#build();
      this.#built = true;
    }
    super.connectedCallback();
  }

  #build(): void {
    const style = document.createElement('style');
    style.textContent = STYLE;

    const label = document.createElement('label');
    label.className = 'bp-select-label';
    label.textContent = 'Selecciona';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'bp-select-input';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', this.#listboxId);
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('placeholder', 'Buscar…');
    label.append(input);

    this.listen(input, 'input', () => {
      this.#query = input.value;
      this.#open = true;
      this.#activeIndex = this.#firstMatch();
      this.requestRender();
    });
    this.listen(input, 'focus', () => {
      this.#open = true;
      // Opening by focus does not preselect: ↓/↑ choose the active option.
      this.#activeIndex = -1;
      this.requestRender();
    });
    this.listen(input, 'blur', () => {
      this.#close();
    });
    this.listen(input, 'keydown', (event) => this.#onKeydown(event));

    const listbox = document.createElement('ul');
    listbox.className = 'bp-select-listbox';
    listbox.id = this.#listboxId;
    listbox.setAttribute('role', 'listbox');
    listbox.hidden = true;

    this.append(style, label, listbox);
    if (this.#value !== '') {
      const selected = this.#options.find((candidate) => candidate.value === this.#value);
      if (selected) input.value = selected.label;
    }
  }

  #matches(): readonly BpSelectSearchOption[] {
    const needle = normalize(this.#query.trim());
    if (needle === '') return this.#options;
    return this.#options.filter((option) => normalize(option.label).includes(needle));
  }

  #firstMatch(): number {
    const first = this.#matches()[0];
    if (first === undefined) return -1;
    return this.#options.indexOf(first);
  }

  #onKeydown(event: Event): void {
    const keyEvent = event as KeyboardEvent;
    if (!(keyEvent.target instanceof HTMLInputElement)) return;
    const matches = this.#matches();
    if (keyEvent.key === 'ArrowDown') {
      keyEvent.preventDefault();
      this.#open = true;
      this.#activeIndex = this.#nextIndex(matches, this.#activeIndex, 1);
      this.requestRender();
      return;
    }
    if (keyEvent.key === 'ArrowUp') {
      keyEvent.preventDefault();
      this.#activeIndex = this.#nextIndex(matches, this.#activeIndex, -1);
      this.requestRender();
      return;
    }
    if (keyEvent.key === 'Enter') {
      keyEvent.preventDefault();
      const active = this.#activeOption(matches);
      if (active) {
        this.#select(active);
      } else if (matches.length === 1) {
        this.#select(matches[0]!);
      }
      return;
    }
    if (keyEvent.key === 'Escape') {
      keyEvent.preventDefault();
      this.#close();
    }
  }

  /**
   * Global index (inside `#options`) of the next active option within the
   * current match list; clamps at the ends without wrapping, `−1` when empty.
   */
  #nextIndex(matches: readonly BpSelectSearchOption[], current: number, step: 1 | -1): number {
    if (matches.length === 0) return -1;
    const values = this.#options.map((option) => option.value);
    const matchIndices = matches.map((match) => values.indexOf(match.value));
    if (current < 0) {
      return step === 1 ? Math.min(...matchIndices) : Math.max(...matchIndices);
    }
    const candidates = matchIndices.filter((index) =>
      step === 1 ? index > current : index < current,
    );
    if (candidates.length === 0) return current;
    return step === 1 ? Math.min(...candidates) : Math.max(...candidates);
  }

  #activeOption(matches: readonly BpSelectSearchOption[]): BpSelectSearchOption | undefined {
    const activeIndex = this.#activeIndex;
    if (activeIndex < 0) return undefined;
    return matches.find((match) => this.#options.indexOf(match) === activeIndex);
  }

  #close(): void {
    this.#open = false;
    this.#activeIndex = -1;
    this.requestRender();
  }

  #select(option: BpSelectSearchOption): void {
    this.#value = option.value;
    this.#query = '';
    const input = this.querySelector<HTMLInputElement>('input[role="combobox"]');
    if (input) input.value = option.label;
    this.#close();
    this.dispatchEvent(
      new CustomEvent<BpSelectSearchChangeDetail>('change', {
        detail: { value: option.value, label: option.label },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render(): void {
    if (!this.#built) return;
    const input = this.querySelector<HTMLInputElement>('input[role="combobox"]');
    const listbox = this.querySelector('.bp-select-listbox');
    if (!input || !(listbox instanceof HTMLElement)) return;

    input.setAttribute('aria-expanded', this.#open ? 'true' : 'false');
    if (!this.#open) {
      listbox.hidden = true;
      listbox.textContent = '';
      input.removeAttribute('aria-activedescendant');
      return;
    }

    const matches = this.#matches();
    listbox.hidden = false;
    listbox.textContent = '';
    if (matches.length === 0) {
      const none = document.createElement('li');
      none.className = 'bp-select-none';
      none.textContent = 'Sin coincidencias';
      listbox.append(none);
      input.removeAttribute('aria-activedescendant');
      return;
    }

    let optionIndex = 0;
    let activeId: string | null = null;
    for (const option of this.#options) {
      if (!matches.includes(option)) continue;
      const item = document.createElement('li');
      item.setAttribute('role', 'option');
      item.id = `${this.#listboxId}-option-${optionIndex}`;
      item.textContent = option.label;
      const isActive = this.#options.indexOf(option) === this.#activeIndex;
      item.setAttribute(
        'aria-selected',
        isActive || option.value === this.#value ? 'true' : 'false',
      );
      if (isActive) activeId = item.id;
      // mousedown prevents the input blur so the click still selects.
      this.listen(item, 'mousedown', (event) => event.preventDefault());
      this.listen(item, 'click', () => {
        this.#select(option);
      });
      listbox.append(item);
      optionIndex += 1;
    }
    if (activeId !== null) {
      input.setAttribute('aria-activedescendant', activeId);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }
}

customElements.define(TAG, BpSelectSearch);

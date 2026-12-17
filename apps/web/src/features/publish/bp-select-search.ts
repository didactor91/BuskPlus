/**
 * bp-select-search: searchable select (TDD §5.2: `options`, `value`,
 * `change`). A WAI-ARIA combobox/listbox pair in light DOM: typing filters
 * (case- and accent-insensitive), ArrowUp/Down move the active option,
 * Enter selects, Escape/Tab close without selecting, and a click selects.
 * The chosen option is marked `aria-selected`, never color only; inputs and
 * options sit on ≥44px targets with ≥12px text.
 */
import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-select-search';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface BpSelectSearchChangeDetail {
  readonly value: string;
  readonly label: string;
}

const STYLE = `
bp-select-search { display: block; }
bp-select-search .ss-label { display: block; margin: 0 0 4px; font-size: 0.875rem; font-weight: 650; color: var(--text); }
bp-select-search input {
  width: 100%; box-sizing: border-box; min-height: 44px; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--text); font: inherit; font-size: 0.875rem;
}
bp-select-search input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-select-search [role="listbox"] {
  margin: 4px 0 0; padding: 0; list-style: none;
  border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface);
  max-height: 240px; overflow-y: auto;
}
bp-select-search [role="option"] {
  display: flex; align-items: center; min-height: 44px; padding: 8px 12px;
  font-size: 0.875rem; color: var(--text); cursor: pointer;
}
bp-select-search [role="option"][aria-activedescendant-active="true"] { background: var(--accent-soft); }
bp-select-search [role="option"][aria-selected="true"] { font-weight: 700; }
bp-select-search [role="option"][aria-disabled="true"] { color: var(--muted); cursor: default; }
`;

let instanceCounter = 0;

/** Case- and accent-insensitive haystack for filtering. */
const haystackOf = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export class BpSelectSearch extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    // `value` is deliberately not observed: the class property owns the
    // selection state (an observed attribute would install a BaseElement
    // accessor shadowing it).
    return ['options', 'label', 'placeholder'];
  }

  #options: readonly SelectOption[] = [];
  #value = '';
  #filter = '';
  #activeIndex = -1;
  #open = false;
  #built = false;
  #ids = { input: '', list: '' };

  constructor() {
    super();
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.append(style);
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    if (name === 'options') {
      this.#options = this.#parseOptions(newValue);
      this.#open = false;
    }
    void name;
  }

  #parseOptions(raw: string | null): readonly SelectOption[] {
    if (raw === null || raw.trim() === '') return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const options: SelectOption[] = [];
      for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue;
        const doc = item as Record<string, unknown>;
        if (typeof doc['value'] !== 'string' || typeof doc['label'] !== 'string') continue;
        options.push({ value: doc['value'], label: doc['label'] });
      }
      return options;
    } catch {
      return [];
    }
  }

  override connectedCallback(): void {
    if (!this.#built) {
      this.#value = this.getAttribute('value') ?? '';
      this.#build();
      this.#built = true;
    }
    super.connectedCallback();
  }

  #build(): void {
    instanceCounter += 1;
    const suffix = String(instanceCounter);
    const inputId = `bp-ss-input-${suffix}`;
    const listId = `bp-ss-list-${suffix}`;
    this.#ids = { input: inputId, list: listId };

    const label = document.createElement('label');
    label.className = 'ss-label';
    label.setAttribute('for', inputId);

    const field = document.createElement('input');
    field.id = inputId;
    field.type = 'text';
    field.setAttribute('role', 'combobox');
    field.setAttribute('aria-expanded', 'false');
    field.setAttribute('aria-controls', listId);
    field.setAttribute('aria-autocomplete', 'list');
    field.autocomplete = 'off';
    field.spellcheck = false;

    const list = document.createElement('ul');
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.hidden = true;

    this.listen(field, 'input', () => {
      this.#filter = field.value;
      this.#activeIndex = -1;
      this.#setOpen(true);
      this.renderNow();
    });
    this.listen(field, 'focus', () => {
      if (this.#options.length > 0) this.#setOpen(true);
    });
    this.listen(field, 'keydown', (event) => this.#onKey(event as KeyboardEvent));
    this.listen(field, 'blur', () => {
      // Click on an option fires before the blur commit; wait a tick.
      setTimeout(() => {
        if (!this.matches(':focus-within')) this.#setOpen(false);
      }, 0);
    });

    this.append(label, field, list);
  }

  #field(): HTMLInputElement {
    const field = this.querySelector<HTMLInputElement>('input');
    if (field === null) throw new Error('bp-select-search: input unavailable before connecting');
    return field;
  }

  #setOpen(open: boolean): void {
    this.#open = open;
    this.renderNow();
  }

  #visibleOptions(): readonly SelectOption[] {
    const needle = haystackOf(this.#filter.trim());
    if (needle.length === 0) return this.#options;
    return this.#options.filter((option) => haystackOf(option.label).includes(needle));
  }

  #onKey(event: KeyboardEvent): void {
    const visible = this.#visibleOptions();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.#open) this.#setOpen(true);
      this.#activeIndex = Math.min(this.#activeIndex + 1, visible.length - 1);
      this.renderNow();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.#activeIndex = Math.max(this.#activeIndex - 1, 0);
      this.renderNow();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const exact = this.#options.find(
        (option) => haystackOf(option.label) === haystackOf(this.#field().value.trim()),
      );
      const candidate = this.#activeIndex >= 0 ? (visible[this.#activeIndex] ?? null) : null;
      const chosen = candidate ?? exact ?? null;
      if (chosen !== null) this.#choose(chosen);
      else this.#setOpen(false);
      return;
    }
    if (event.key === 'Escape') {
      this.#setOpen(false);
      this.#activeIndex = -1;
      this.renderNow();
      return;
    }
    if (event.key === 'Tab') {
      this.#setOpen(false);
    }
  }

  #choose(option: SelectOption): void {
    this.#value = option.value;
    this.#filter = '';
    this.#activeIndex = -1;
    this.#setOpen(false);
    this.dispatchEvent(
      new CustomEvent<BpSelectSearchChangeDetail>('change', {
        detail: { value: option.value, label: option.label },
        bubbles: true,
        composed: true,
      }),
    );
    this.renderNow();
  }

  /** Programmatic selection for hosts and tests; emits `change`. */
  select(value: string): void {
    const option = this.#options.find((candidate) => candidate.value === value);
    if (option !== undefined) this.#choose(option);
  }

  clear(): void {
    this.#value = '';
    this.#filter = '';
    this.#activeIndex = -1;
    this.renderNow();
  }

  get value(): string {
    return this.#value;
  }

  set value(next: string) {
    this.#value = next;
    this.setAttribute('value', next);
    this.renderNow();
  }

  override render(): void {
    const field = this.querySelector<HTMLInputElement>('input');
    const list = this.querySelector<HTMLElement>('[role="listbox"]');
    if (field === null || list === null) return;

    const labelText = this.getAttribute('label') ?? '';
    const label = this.querySelector('label');
    if (label !== null) label.textContent = labelText;
    const placeholder = this.getAttribute('placeholder');
    if (placeholder !== null) field.placeholder = placeholder;

    const selected = this.#options.find((option) => option.value === this.#value) ?? null;
    const visible = this.#visibleOptions();
    const expanded = this.#open && (visible.length > 0 || this.#filter.trim().length > 0);
    field.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    if (!expanded) {
      field.value = selected?.label ?? (this.#value === '' ? '' : this.#value);
      list.hidden = true;
      field.removeAttribute('aria-activedescendant');
      return;
    } else if (this.#filter !== '') {
      field.value = this.#filter;
    }

    list.hidden = false;
    const fragment = document.createDocumentFragment();
    if (visible.length === 0) {
      const empty = document.createElement('li');
      empty.setAttribute('role', 'option');
      empty.setAttribute('aria-disabled', 'true');
      empty.textContent = 'Sin resultados';
      fragment.append(empty);
    }
    const active = visible[this.#activeIndex] ?? null;
    for (const option of visible) {
      const item = document.createElement('li');
      item.setAttribute('role', 'option');
      item.id = `${this.#ids.list}-${option.value}`;
      item.textContent = option.label;
      if (option.value === this.#value) item.setAttribute('aria-selected', 'true');
      if (active !== null && option.value === active.value) {
        item.setAttribute('aria-activedescendant-active', 'true');
        field.setAttribute('aria-activedescendant', item.id);
      }
      this.listen(item, 'mousedown', (event) => event.preventDefault());
      this.listen(item, 'click', () => this.#choose(option));
      fragment.append(item);
    }
    list.replaceChildren(fragment);
    if (active === null) field.removeAttribute('aria-activedescendant');
  }
}

customElements.define(TAG, BpSelectSearch);

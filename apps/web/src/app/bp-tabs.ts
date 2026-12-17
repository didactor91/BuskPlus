/**
 * bp-tabs: accessible tablist (TDD §5.2).
 * Inputs: `items` (JSON 'TabItem[]'), `value`. Output: `change` event with
 * typed detail. Keyboard: Arrow keys, Home, End, roving tabindex
 * (automatic activation). Selection is exposed through aria-selected, so
 * it never relies on color alone. Touch targets ≥ 44 px.
 */

import { BaseElement } from '../core/base-element.js';

export interface TabItem {
  readonly value: string;
  readonly label: string;
}

export interface BpTabsChangeDetail {
  readonly value: string;
  readonly index: number;
}

const TAG = 'bp-tabs';
const STYLE = `
:host { display: block; }
.tabs { display: flex; gap: 2px; padding: 4px; background: var(--line); border-radius: var(--r-m); }
.tab {
  flex: 1 0 auto; min-height: 44px; min-width: 44px; padding: 0 12px;
  border: 0; border-radius: var(--r-s); background: none; color: var(--muted);
  font: inherit; font-weight: 600; font-size: 1rem; cursor: pointer; white-space: nowrap;
}
.tab[aria-selected="true"] {
  background: var(--surface); color: var(--text);
  box-shadow: 0 1px 3px rgb(0 0 0 / .12); border-bottom: 2px solid var(--accent-text);
}
.tab:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .tab { transition: none; } }
`;

export class BpTabs extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['items', 'value'];
  }

  #items: readonly TabItem[] = [];
  #selectedIndex = 0;

  static get is(): string {
    return TAG;
  }

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.append(style);
    const list = document.createElement('div');
    list.className = 'tabs';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', 'Secciones');
    list.addEventListener('keydown', (event) => this.#onKeydown(event));
    list.addEventListener('click', (event) => this.#onClick(event));
    root.append(list);
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    if (name === 'items') {
      const fallbackPlus = (raw: string): readonly TabItem[] => {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (!Array.isArray(parsed)) return [];
          if (parsed.length === 0) return [];
          if (parsed.some((entry) => this.#invalidTab(entry as unknown))) return [];
          return parsed as readonly TabItem[];
        } catch {
          return [];
        }
      };
      this.#items = newValue === null ? [] : fallbackPlus(newValue);
    } else if (name === 'value') {
      const index = this.#items.findIndex((item) => item.value === newValue);
      this.#selectedIndex = index === -1 ? 0 : index;
    }
  }

  #invalidTab(entry: unknown): boolean {
    if (entry === null || typeof entry !== 'object') return true;
    const candidate = entry as Partial<TabItem>;
    return typeof candidate.label !== 'string' || candidate.label.trim() === '';
  }

  #tabValues(): readonly string[] {
    return this.#items.map((item) => item.value);
  }

  #select(index: number, notify: boolean): void {
    const values = this.#tabValues();
    if (values.length === 0) return;
    const bounded = ((index % values.length) + values.length) % values.length;
    this.#selectedIndex = bounded;
    const previous = this.getAttribute('value');
    const next = values[bounded];
    if (next === undefined) return;
    if (previous !== next) this.setAttribute('value', next);
    this.#syncButtons();
    if (notify && next !== undefined) {
      this.dispatchEvent(
        new CustomEvent<BpTabsChangeDetail>('change', {
          detail: { value: next, index: bounded },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  #syncButtons(): void {
    const root = this.shadowRoot;
    if (!root) return;
    const list = root.querySelector<HTMLElement>('[role="tablist"]');
    if (!list) return;
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const values = this.#tabValues();
    if (buttons.length !== values.length) {
      buttons.forEach((button) => button.remove());
      values.forEach((value, index) => {
        const item = this.#items[index];
        if (!item) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tab';
        button.setAttribute('role', 'tab');
        button.dataset.value = value;
        button.textContent = item.label;
        list.append(button);
      });
    }
    for (const button of list.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
      const value = button.dataset.value;
      const index = value !== undefined ? values.indexOf(value) : -1;
      const isCurrent = index === this.#selectedIndex;
      button.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
      button.setAttribute('tabindex', isCurrent ? '0' : '-1');
    }
  }

  #onKeydown(event: KeyboardEvent): void {
    const lengths = this.#tabValues().length;
    if (lengths === 0) return;
    const step = this.#keyStep(event.key);
    if (step === 0) return;
    event.preventDefault();
    const target =
      step === 'first' ? 0 : step === 'last' ? lengths - 1 : this.#selectedIndex + step;
    this.#select(target, true);
    const root = this.shadowRoot;
    const selected = root?.querySelector<HTMLElement>(`[role="tab"][aria-selected="true"]`);
    selected?.focus({ preventScroll: true });
  }

  #keyStep(key: string): 'first' | 'last' | number {
    switch (key) {
      case 'ArrowRight':
      case 'ArrowDown':
        return 1;
      case 'ArrowLeft':
      case 'ArrowUp':
        return -1;
      case 'Home':
        return 'first';
      case 'End':
        return 'last';
      default:
        return 0;
    }
  }

  #onClick(event: MouseEvent): void {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[role="tab"]') : null;
    if (!target) return;
    const values = this.#tabValues();
    const index = target.dataset.value !== undefined ? values.indexOf(target.dataset.value) : -1;
    if (index === -1) return;
    this.#select(index, true);
  }

  override render(): void {
    this.#syncButtons();
  }

  /** Programmatic selection without emitting a change event. */
  selectValue(value: string): void {
    const index = this.#tabValues().indexOf(value);
    if (index === -1) return;
    this.#select(index, false);
  }
}

customElements.define(TAG, BpTabs);

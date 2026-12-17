/**
 * bp-type-picker: the five base load types S V C P RC (TDD §5.2, spec §1).
 * Input: `value` attribute (JSON array or comma-separated list of types).
 * Output: `change` with the full normalized value. Toggle buttons expose the
 * pressed state through aria-pressed (never color only) and sit on ≥44px
 * touch targets. Light DOM, presentation-only styles namespaced by tag.
 */
import { BaseElement } from '../../core/base-element.js';
import type { LoadType } from '@buskplu/schema';

const TAG = 'bp-type-picker';

export interface BpTypePickerChangeDetail {
  readonly value: readonly LoadType[];
}

interface TypeOption {
  readonly value: LoadType;
  readonly name: string;
}

const OPTIONS: readonly TypeOption[] = [
  { value: 'S', name: 'Secos (S)' },
  { value: 'V', name: 'Verdura (V)' },
  { value: 'C', name: 'Congelados (C)' },
  { value: 'P', name: 'Pan (P)' },
  { value: 'RC', name: 'Recogida (RC)' },
];

const STYLE = `
bp-type-picker { display: block; }
bp-type-picker .types { display: flex; flex-wrap: wrap; gap: 6px; }
bp-type-picker .type {
  min-height: 44px; min-width: 44px; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650; font-size: 0.875rem;
}
bp-type-picker .type[aria-pressed="true"] {
  background: var(--accent-soft); border-color: var(--accent-text); color: var(--accent-text);
}
bp-type-picker .type:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

export class BpTypePicker extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['value'];
  }

  #value: readonly LoadType[] = [];
  #built = false;

  static get is(): string {
    return TAG;
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    if (name !== 'value') return;
    this.#value = newValue === null ? [] : this.#parse(newValue);
  }

  #parse(raw: string): readonly LoadType[] {
    let tokens: string[] = [];
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) tokens = parsed.map(String);
      } catch {
        return [];
      }
    } else {
      tokens = trimmed.split(',');
    }
    const wanted = new Set<LoadType>(tokens.map((token) => token.trim().toUpperCase() as LoadType));
    return OPTIONS.filter((option) => wanted.has(option.value)).map((option) => option.value);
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
    const group = document.createElement('div');
    group.className = 'types';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Tipos de carga');
    for (const option of OPTIONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'type';
      button.textContent = option.value;
      button.setAttribute('aria-label', option.name);
      button.dataset.value = option.value;
      this.listen(button, 'click', () => {
        this.#toggle(option.value);
      });
      group.append(button);
    }
    this.append(group);
  }

  #toggle(type: LoadType): void {
    const wanted = new Set<LoadType>(this.#value);
    if (wanted.has(type)) wanted.delete(type);
    else wanted.add(type);
    this.#value = OPTIONS.filter((option) => wanted.has(option.value)).map(
      (option) => option.value,
    );
    this.dispatchEvent(
      new CustomEvent<BpTypePickerChangeDetail>('change', {
        detail: { value: this.#value },
        bubbles: true,
        composed: true,
      }),
    );
    this.requestRender();
  }

  override render(): void {
    for (const button of this.querySelectorAll<HTMLButtonElement>('button.type')) {
      const type = button.dataset.value as LoadType | undefined;
      button.setAttribute(
        'aria-pressed',
        type !== undefined && this.#value.includes(type) ? 'true' : 'false',
      );
    }
  }

  /** Current selected types (picker order), read-only for hosts. */
  get types(): readonly LoadType[] {
    return this.#value;
  }

  set types(value: readonly LoadType[]) {
    this.#value = this.#parse(JSON.stringify([...value]));
    this.requestRender();
  }
}

customElements.define(TAG, BpTypePicker);

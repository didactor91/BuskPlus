/**
 * bp-cart-stepper: per-stop cart counter − / input / + (TDD §5.2, v11 parity).
 * Inputs: `value`, `min`, `max` attributes (integers). Output: `change` with
 * the clamped value, emitted only when the value actually changes. Buttons
 * and the labelled input sit on ≥44px touch targets and carry aria-labels.
 * Light DOM because it hosts a form control; styles namespaced by tag.
 */
import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-cart-stepper';

export interface BpCartStepperChangeDetail {
  readonly value: number;
}

const STYLE = `
bp-cart-stepper { display: block; }
bp-cart-stepper .stepper { display: inline-flex; align-items: stretch; gap: 6px; }
bp-cart-stepper .sb {
  min-height: 44px; min-width: 44px; padding: 0;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 750; font-size: 1.1rem; line-height: 1;
}
bp-cart-stepper .sval { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; min-width: 64px; }
bp-cart-stepper .sval small { color: var(--muted); font-size: 0.75rem; font-weight: 650; }
bp-cart-stepper input {
  width: 64px; min-height: 32px; padding: 2px 6px; text-align: center;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--bg); color: var(--text);
  font: 650 1rem var(--mono);
}
bp-cart-stepper .sb:focus-visible, bp-cart-stepper input:focus-visible {
  outline: 2px solid var(--accent-text); outline-offset: 2px;
}
`;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export class BpCartStepper extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['value', 'min', 'max'];
  }

  #value = 0;
  #min = 0;
  #max = 99;
  #built = false;

  static get is(): string {
    return TAG;
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    const parsed = newValue === null ? Number.NaN : Number.parseInt(newValue, 10);
    if (name === 'value') this.#value = Number.isInteger(parsed) ? parsed : 0;
    else if (name === 'min') this.#min = Number.isInteger(parsed) ? parsed : 0;
    else if (name === 'max') this.#max = Number.isInteger(parsed) ? parsed : 99;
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

  #input(): HTMLInputElement {
    const field = this.querySelector<HTMLInputElement>('input');
    if (!field) throw new Error('bp-cart-stepper: missing input');
    return field;
  }

  #build(): void {
    const stepper = document.createElement('div');
    stepper.className = 'stepper';

    const dec = document.createElement('button');
    dec.type = 'button';
    dec.className = 'sb dec';
    dec.textContent = '−';
    dec.setAttribute('aria-label', 'Un carro menos');
    this.listen(dec, 'click', () => {
      this.#commit(this.#value - 1);
    });

    const label = document.createElement('label');
    label.className = 'sval';
    const small = document.createElement('small');
    small.textContent = 'Carros';
    const field = document.createElement('input');
    field.type = 'text';
    field.inputMode = 'numeric';
    field.setAttribute('pattern', '[0-9]*');
    field.setAttribute('aria-label', 'Carros');
    field.autocomplete = 'off';
    this.listen(field, 'change', (event) => {
      // Keep the native change from bubbling further: the component emits its
      // own `change` with the clamped value from itself as the target.
      event.stopPropagation();
      const raw = field.value.trim();
      const parsed = raw === '' ? Number.NaN : Number.parseInt(raw, 10);
      if (Number.isInteger(parsed)) this.#commit(parsed);
      else field.value = String(this.#value);
    });
    label.append(small, field);

    const inc = document.createElement('button');
    inc.type = 'button';
    inc.className = 'sb inc';
    inc.textContent = '+';
    inc.setAttribute('aria-label', 'Un carro más');
    this.listen(inc, 'click', () => {
      this.#commit(this.#value + 1);
    });

    stepper.append(dec, label, inc);
    this.append(stepper);
    this.renderNow();
  }

  /** Applies the new value within [min, max]; emits change only on real changes. */
  #commit(candidate: number): void {
    const next = clamp(candidate, this.#min, this.#max);
    if (next === this.#value) {
      this.#input().value = String(this.#value);
      return;
    }
    this.#value = next;
    this.#input().value = String(next);
    this.dispatchEvent(
      new CustomEvent<BpCartStepperChangeDetail>('change', {
        detail: { value: next },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render(): void {
    const field = this.querySelector<HTMLInputElement>('input');
    if (field === null) return;
    field.value = String(this.#value);
    field.maxLength = String(this.#max).length;
  }

  get value(): number {
    return this.#value;
  }

  set value(candidate: number) {
    this.#value = Number.isInteger(candidate) ? clamp(candidate, this.#min, this.#max) : 0;
    this.requestRender();
  }
}

customElements.define(TAG, BpCartStepper);

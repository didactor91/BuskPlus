/**
 * bp-wizard: accessible multi-step wizard (TDD §5.2, «bp-wizard»: `steps`
 * input, `next`/`finish` events). Data-driven like the other BuskPlu
 * components: the host reads/writes `steps` (JSON) and `step` (0-based
 * index), appends its step content into `body`, and validates on the
 * cancelable `next`/`finish` events — `event.preventDefault()` keeps the
 * wizard on the step. `back` is informational. Light DOM so the router
 * finds the view heading without crossing shadow boundaries.
 */
import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-wizard';

export interface WizardStep {
  readonly id: string;
  readonly title: string;
}

export interface BpWizardEventDetail {
  readonly index: number;
  readonly step: string;
}

const STYLE = `
bp-wizard { display: block; }
bp-wizard .wizard-status { margin: 0 0 8px; font-size: 0.875rem; color: var(--muted); }
bp-wizard .wizard-nav { display: flex; gap: 10px; margin-top: 12px; }
bp-wizard button {
  min-height: 44px; min-width: 44px; padding: 10px 18px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650; font-size: 0.875rem;
}
bp-wizard button.wizard-next {
  background: var(--accent-soft); border-color: var(--accent-text); color: var(--accent-text);
}
bp-wizard button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

export class BpWizard extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['steps', 'step'];
  }

  #steps: readonly WizardStep[] = [];
  #index = 0;

  static get is(): string {
    return TAG;
  }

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
    if (name === 'steps') {
      this.#steps = this.#parseSteps(newValue);
      if (this.#index >= this.#steps.length) this.#index = Math.max(0, this.#steps.length - 1);
    } else if (name === 'step') {
      const parsed = newValue === null ? Number.NaN : Number.parseInt(newValue, 10);
      if (Number.isInteger(parsed)) {
        this.#index = Math.min(Math.max(parsed, 0), Math.max(0, this.#steps.length - 1));
      }
    }
  }

  #parseSteps(raw: string | null): readonly WizardStep[] {
    if (raw === null || raw.trim() === '') return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const steps: WizardStep[] = [];
      for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue;
        const doc = item as Record<string, unknown>;
        if (typeof doc['id'] !== 'string' || typeof doc['title'] !== 'string') continue;
        steps.push({ id: doc['id'], title: doc['title'] });
      }
      return steps;
    } catch {
      return [];
    }
  }

  override connectedCallback(): void {
    if (this.querySelector('.wizard-body') === null) {
      const status = document.createElement('p');
      status.className = 'wizard-status';
      status.setAttribute('aria-live', 'polite');
      const body = document.createElement('div');
      body.className = 'wizard-body';
      const nav = document.createElement('div');
      nav.className = 'wizard-nav';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'wizard-back';
      back.textContent = 'Anterior';
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'wizard-next';
      this.listen(back, 'click', () => this.#goBack());
      this.listen(next, 'click', () => this.#goNext());
      nav.append(back, next);
      this.append(status, body, nav);
    }
    super.connectedCallback();
  }

  override render(): void {
    const status = this.querySelector('.wizard-status');
    if (status !== null) {
      const step = this.#steps[this.#index];
      status.textContent =
        this.#steps.length === 0
          ? ''
          : `Paso ${this.#index + 1} de ${this.#steps.length}: ${step?.title ?? ''}`;
    }
    const back = this.querySelector<HTMLButtonElement>('button.wizard-back');
    if (back !== null) back.hidden = this.#index === 0;
    const next = this.querySelector<HTMLButtonElement>('button.wizard-next');
    if (next !== null) {
      const last = this.#index >= this.#steps.length - 1;
      next.textContent = last ? 'Finalizar' : 'Siguiente';
    }
  }

  get steps(): readonly WizardStep[] {
    return this.#steps;
  }

  get stepIndex(): number {
    return this.#index;
  }

  set stepIndex(index: number) {
    this.#index = Math.min(Math.max(index, 0), Math.max(0, this.#steps.length - 1));
    this.setAttribute('step', String(this.#index));
    this.renderNow();
  }

  /** Content container for the host's step content. */
  get body(): HTMLElement {
    const body = this.querySelector<HTMLElement>('.wizard-body');
    if (body === null) throw new Error('bp-wizard: body is unavailable before connecting');
    return body;
  }

  reset(): void {
    this.stepIndex = 0;
  }

  #detail(): BpWizardEventDetail {
    const step = this.#steps[this.#index];
    return { index: this.#index, step: step?.id ?? '' };
  }

  #goBack(): void {
    if (this.#index === 0) return;
    this.dispatchEvent(new CustomEvent<BpWizardEventDetail>('back', { detail: this.#detail() }));
    this.stepIndex = this.#index - 1;
  }

  #goNext(): void {
    const last = this.#index >= this.#steps.length - 1;
    const type = last ? 'finish' : 'next';
    const event = new CustomEvent<BpWizardEventDetail>(type, {
      detail: this.#detail(),
      cancelable: true,
      bubbles: true,
      composed: true,
    });
    const cancelled = !this.dispatchEvent(event);
    if (cancelled || last) return; // finish keeps the step; the host decides.
    this.stepIndex = this.#index + 1;
  }
}

customElements.define(TAG, BpWizard);

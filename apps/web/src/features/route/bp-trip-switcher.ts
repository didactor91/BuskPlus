/**
 * bp-trip-switcher: chips de viaje (TDD §5.2, RFC FR-D2).
 * Inputs: `trips` attribute (JSON `[{id, label}]`), `active` attribute (id).
 * Output: `select` with `{id, index}`. The active chip is marked with
 * aria-pressed, never color only; chips are ≥44px touch targets. Light DOM
 * with presentation styles namespaced by tag.
 */
import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-trip-switcher';

export interface TripChip {
  readonly id: string;
  readonly label: string;
}

export interface BpTripSwitcherSelectDetail {
  readonly id: string;
  readonly index: number;
}

const STYLE = `
bp-trip-switcher { display: block; }
bp-trip-switcher .chips { display: flex; flex-wrap: wrap; gap: 6px; }
bp-trip-switcher .chip {
  min-height: 44px; min-width: 44px; padding: 8px 14px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650;
}
bp-trip-switcher .chip[aria-pressed="true"] {
  background: var(--accent-soft); border-color: var(--accent-text); color: var(--accent-text);
}
bp-trip-switcher .chip:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

export class BpTripSwitcher extends BaseElement {
  static override get observedAttributes(): readonly string[] {
    return ['trips', 'active'];
  }

  #trips: readonly TripChip[] = [];
  #active: string | null = null;
  #built = false;

  static get is(): string {
    return TAG;
  }

  protected override onAttribute(
    name: string,
    _oldValue: string | null,
    newValue: string | null,
  ): void {
    if (name === 'trips') {
      this.#trips = newValue === null ? [] : this.#parseTrips(newValue);
      if (this.#active !== null && !this.#trips.some((trip) => trip.id === this.#active)) {
        this.#active = null;
      }
    } else if (name === 'active') {
      this.#active = newValue;
    }
  }

  /** Validation boundary for the JSON chip list. */
  #parseTrips(raw: string): readonly TripChip[] {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const chips: TripChip[] = [];
      for (const entry of parsed) {
        if (entry === null || typeof entry !== 'object') continue;
        const candidate = entry as Partial<TripChip>;
        if (typeof candidate.id !== 'string' || candidate.id === '') continue;
        if (typeof candidate.label !== 'string' || candidate.label.trim() === '') continue;
        chips.push({ id: candidate.id, label: candidate.label });
      }
      return chips;
    } catch {
      return [];
    }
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
    group.className = 'chips';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Viajes');
    this.listen(group, 'click', (event) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>('button.chip') : null;
      if (target === null) return;
      const id = target.dataset.id;
      if (id === undefined) return;
      const index = this.#trips.findIndex((trip) => trip.id === id);
      if (index === -1) return;
      this.dispatchEvent(
        new CustomEvent<BpTripSwitcherSelectDetail>('select', {
          detail: { id, index },
          bubbles: true,
          composed: true,
        }),
      );
    });
    this.append(group);
    this.renderNow();
  }

  override render(): void {
    const group = this.querySelector<HTMLElement>('.chips');
    if (group === null) return;
    const existing = [...group.querySelectorAll<HTMLButtonElement>('button.chip')];
    if (existing.length !== this.#trips.length) {
      existing.forEach((chip) => chip.remove());
      this.#trips.forEach((trip) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.dataset.id = trip.id;
        chip.textContent = trip.label;
        group.append(chip);
      });
    }
    for (const chip of group.querySelectorAll<HTMLButtonElement>('button.chip')) {
      const id = chip.dataset.id;
      chip.setAttribute('aria-pressed', id !== undefined && id === this.#active ? 'true' : 'false');
    }
  }
}

customElements.define(TAG, BpTripSwitcher);

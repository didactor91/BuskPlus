/**
 * bp-plan-week: plantillas semanales por día y turno (TDD §5.2, T-023).
 * Input: `plan` attribute (JSON `PlanWeek`). Outputs: `load` (load the
 * planned trips of the selected day/shift into Mi Ruta) and `save` (save the
 * current Mi Ruta trip as a template of the selected day/shift). Day/shift
 * selection is presentation state of the component itself, so the contract
 * stays exactly «plan» in → «load»/«save» out. Light DOM, namespaced styles,
 * ≥44px touch targets and aria-pressed state (never color only).
 */
import type { Shift } from '@buskplu/schema';
import { BaseElement } from '../../core/base-element.js';
import type { PlanWeek, Weekday } from './plan-model.js';
import { PLAN_DAYS, PLAN_SHIFTS, emptyPlanWeek, parsePlanWeek, planKey } from './plan-model.js';

const TAG = 'bp-plan-week';

export interface BpPlanWeekLoadDetail {
  readonly day: Weekday;
  readonly shift: Shift;
  /** Planned trips the listener will load. */
  readonly count: number;
}

export interface BpPlanWeekSaveDetail {
  readonly day: Weekday;
  readonly shift: Shift;
}

const STYLE = `
bp-plan-week { display: block; }
bp-plan-week .group { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
bp-plan-week .chip {
  min-height: 44px; min-width: 44px; padding: 8px 12px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: inherit; font-size: 14px; font-weight: 650;
}
bp-plan-week .chip[aria-pressed="true"] {
  background: var(--accent-soft); border-color: var(--accent-text); color: var(--accent-text);
}
bp-plan-week .chip:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-plan-week ol { list-style: none; padding: 0; margin: 0 0 12px; display: grid; gap: 8px; }
bp-plan-week li[data-plan-entry] {
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); padding: 10px 12px; font-size: 14px;
}
bp-plan-week .muted { color: var(--muted); font-size: 14px; }
bp-plan-week .actions { display: flex; flex-wrap: wrap; gap: 8px; }
bp-plan-week .actions button {
  min-height: 44px; padding: 10px 16px; border-radius: var(--r-m);
  border: 1px solid var(--line); background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650;
}
bp-plan-week .actions [data-act="load"] {
  background: var(--accent); border-color: var(--accent); color: var(--on-accent);
}
bp-plan-week .actions button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
`;

export class BpPlanWeek extends BaseElement {
  #plan: PlanWeek = emptyPlanWeek();

  static get is(): string {
    return TAG;
  }

  /** Data-driven input: the whole weekly template as a property or attribute. */
  get plan(): PlanWeek {
    return this.#plan;
  }

  set plan(value: PlanWeek) {
    this.#plan = parsePlanWeek(value) ?? emptyPlanWeek();
    this.requestRender();
  }

  override connectedCallback(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    if (this.querySelector('.group') === null) this.#build();
    super.connectedCallback();
  }

  #build(): void {
    const days = document.createElement('div');
    days.className = 'group';
    days.setAttribute('role', 'group');
    days.setAttribute('aria-label', 'Día de la semana');
    PLAN_DAYS.forEach((label, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.dataset.day = String(index + 1);
      chip.textContent = label;
      days.append(chip);
    });

    const shifts = document.createElement('div');
    shifts.className = 'group';
    shifts.setAttribute('role', 'group');
    shifts.setAttribute('aria-label', 'Turno');
    for (const shift of PLAN_SHIFTS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.dataset.shift = shift.id;
      chip.textContent = shift.label;
      shifts.append(chip);
    }

    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.dataset.planEmpty = '';
    empty.hidden = true;

    const list = document.createElement('ol');
    list.setAttribute('aria-label', 'Viajes planificados');

    const actions = document.createElement('div');
    actions.className = 'actions';
    const load = document.createElement('button');
    load.type = 'button';
    load.dataset.act = 'load';
    load.textContent = 'Cargar en Mi Ruta';
    const save = document.createElement('button');
    save.type = 'button';
    save.dataset.act = 'save';
    save.textContent = 'Guardar Mi Ruta como plantilla';
    actions.append(load, save);

    this.listen(days, 'click', (event) => {
      const chip =
        event.target instanceof Element ? event.target.closest('button[data-day]') : null;
      if (chip === null) return;
      this.#plan = { ...this.#plan, day: Number(chip.getAttribute('data-day')) as Weekday };
      this.renderNow();
    });
    this.listen(shifts, 'click', (event) => {
      const chip =
        event.target instanceof Element ? event.target.closest('button[data-shift]') : null;
      if (chip === null) return;
      this.#plan = { ...this.#plan, shift: (chip.getAttribute('data-shift') ?? 'T') as Shift };
      this.renderNow();
    });
    this.listen(actions, 'click', (event) => {
      const button =
        event.target instanceof Element ? event.target.closest('button[data-act]') : null;
      if (button === null) return;
      const { day, shift } = this.#plan;
      if (button.getAttribute('data-act') === 'load') {
        this.dispatchEvent(
          new CustomEvent<BpPlanWeekLoadDetail>('load', {
            detail: { day, shift, count: (this.#plan.entries[planKey(day, shift)] ?? []).length },
            bubbles: true,
            composed: true,
          }),
        );
      } else {
        this.dispatchEvent(
          new CustomEvent<BpPlanWeekSaveDetail>('save', {
            detail: { day, shift },
            bubbles: true,
            composed: true,
          }),
        );
      }
    });

    this.append(days, shifts, empty, list, actions);
    this.renderNow();
  }

  override render(): void {
    const empty = this.querySelector<HTMLElement>('[data-plan-empty]');
    const list = this.querySelector('ol');
    if (empty === null || list === null) return;
    for (const chip of this.querySelectorAll<HTMLButtonElement>('[data-day]')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.day === String(this.#plan.day)));
    }
    for (const chip of this.querySelectorAll<HTMLButtonElement>('[data-shift]')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.shift === this.#plan.shift));
    }
    const slot = this.#plan.entries[planKey(this.#plan.day, this.#plan.shift)] ?? [];
    list.replaceChildren(
      ...slot.map((entry, index) => {
        const item = document.createElement('li');
        item.dataset.planEntry = '';
        item.textContent = `${index + 1}. ${entry.name.trim() === '' ? 'Sin nombre' : entry.name}`;
        return item;
      }),
    );
    if (slot.length === 0) {
      empty.textContent = `Sin viajes planificados para ${PLAN_DAYS[this.#plan.day - 1] ?? ''} · ${
        PLAN_SHIFTS.find((s) => s.id === this.#plan.shift)?.label ?? ''
      }.`;
      empty.hidden = false;
    } else {
      empty.hidden = true;
    }
  }
}

customElements.define(TAG, BpPlanWeek);

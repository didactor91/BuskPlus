// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-plan-week.js';
import type { BpPlanWeek, BpPlanWeekLoadDetail, BpPlanWeekSaveDetail } from './bp-plan-week.js';
import type { PlanWeek } from './plan-model.js';
const week = (over: Partial<PlanWeek> = {}): PlanWeek => ({
  name: 'Ruta 9',
  day: 2,
  shift: 'M',
  entries: {
    '2M': [
      {
        name: 'Carga matinal',
        load: 'T',
        note: '',
        kind: 'ruta',
        stops: [{ storeId: '02', types: ['S'] }],
      },
      { name: 'Carga matinal 2', load: '', note: '', kind: 'neveras', stops: [] },
    ],
    '4T': [{ name: 'Jueves tarde', load: '', note: '', kind: 'ruta', stops: [] }],
  },
  ...over,
});

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function makeWeek(plan: PlanWeek): Promise<BpPlanWeek> {
  const el = document.createElement('bp-plan-week') as BpPlanWeek;
  el.plan = plan;
  document.body.append(el);
  await settled();
  return el;
}

const pressedLabels = (el: BpPlanWeek): string[] =>
  [...el.querySelectorAll<HTMLButtonElement>('[data-day]')]
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.dataset.day ?? '');

describe('bp-plan-week', () => {
  it('renders Monday–Saturday day chips and the M/T shift toggle', async () => {
    const el = await makeWeek(week());
    const days = [...el.querySelectorAll<HTMLButtonElement>('[data-day]')];
    expect(days.map((b) => b.textContent)).toEqual([
      'Lunes',
      'Martes',
      'Miércoles',
      'Jueves',
      'Viernes',
      'Sábado',
    ]);
    for (const b of days) expect(b.type).toBe('button');
    const shifts = [...el.querySelectorAll<HTMLButtonElement>('[data-shift]')];
    expect(shifts.map((b) => b.textContent)).toEqual(['Mañana', 'Tarde']);
  });

  it('marks the selected day and shift with aria-pressed, never color only', async () => {
    const el = await makeWeek(week({ day: 2, shift: 'T' }));
    expect(pressedLabels(el)).toEqual(['2']);
    const shift = el.querySelector<HTMLButtonElement>('[data-shift="T"]');
    expect(shift?.getAttribute('aria-pressed')).toBe('true');
    expect(
      el.querySelector<HTMLButtonElement>('[data-shift="M"]')?.getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('lists the planned trips of the selected day/shift with their position', async () => {
    const el = await makeWeek(week());
    const items = [...el.querySelectorAll('[data-plan-entry]')];
    expect(items.map((li) => li.textContent)).toEqual(['1. Carga matinal', '2. Carga matinal 2']);
  });

  it('shows an empty state for a day/shift without trips', async () => {
    const el = await makeWeek(week({ day: 5, shift: 'M' }));
    const empty = el.querySelector('[data-plan-empty]');
    expect(empty?.textContent).toContain('Sin viajes planificados');
  });

  it('lets the user pick another day and shift before acting', async () => {
    const el = await makeWeek(week());
    el.querySelector<HTMLButtonElement>('[data-day="4"]')?.click();
    el.querySelector<HTMLButtonElement>('[data-shift="T"]')?.click();
    await settled();
    expect(pressedLabels(el)).toEqual(['4']);
    const items = [...el.querySelectorAll('[data-plan-entry]')].map((li) => li.textContent);
    expect(items).toEqual(['1. Jueves tarde']);
  });

  it('emits load with the selected day, shift and trip count', async () => {
    const el = await makeWeek(week());
    const events: BpPlanWeekLoadDetail[] = [];
    el.addEventListener('load', (event) => {
      events.push((event as CustomEvent<BpPlanWeekLoadDetail>).detail);
    });
    el.querySelector<HTMLButtonElement>('[data-act="load"]')?.click();
    await settled();
    expect(events).toEqual([{ day: 2, shift: 'M', count: 2 }]);
  });

  it('emits save with the selected day and shift', async () => {
    const el = await makeWeek(week());
    const events: BpPlanWeekSaveDetail[] = [];
    el.addEventListener('save', (event) => {
      events.push((event as CustomEvent<BpPlanWeekSaveDetail>).detail);
    });
    el.querySelector<HTMLButtonElement>('[data-day="3"]')?.click();
    el.querySelector<HTMLButtonElement>('[data-shift="M"]')?.click();
    el.querySelector<HTMLButtonElement>('[data-act="save"]')?.click();
    await settled();
    expect(events).toEqual([{ day: 3, shift: 'M' }]);
  });

  it('follows a new plan attribute (selection and list update)', async () => {
    const el = await makeWeek(week());
    el.plan = week({ day: 4, shift: 'T' });
    await settled();
    expect(pressedLabels(el)).toEqual(['4']);
    const items = [...el.querySelectorAll('[data-plan-entry]')].map((li) => li.textContent);
    expect(items).toEqual(['1. Jueves tarde']);
  });

  it('falls back to the empty week when the plan attribute is garbage', async () => {
    const el = document.createElement('bp-plan-week') as BpPlanWeek;
    el.setAttribute('plan', '{no-json');
    document.body.append(el);
    await settled();
    expect(el.querySelector('[data-plan-empty]')?.textContent).toContain('Sin viajes planificados');
  });
});

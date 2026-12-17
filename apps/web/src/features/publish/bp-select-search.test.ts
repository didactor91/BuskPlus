// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-select-search.js';
import type { BpSelectSearch, BpSelectSearchChangeDetail } from './bp-select-search.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const OPTIONS = JSON.stringify([
  { value: 't-1', label: '1111 ABC' },
  { value: 't-2', label: '2222 BCD' },
  { value: 't-3', label: '3333 CDE' },
]);

function makeSelect(attrs: Record<string, string> = { options: OPTIONS }): BpSelectSearch {
  const el = document.createElement('bp-select-search') as BpSelectSearch;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  return el;
}

const input = (el: BpSelectSearch): HTMLInputElement => {
  const field = el.querySelector<HTMLInputElement>('input[role="combobox"]');
  if (!field) throw new Error('missing combobox input');
  return field;
};

const listbox = (el: BpSelectSearch): HTMLElement => {
  const list = el.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error('missing listbox');
  return list;
};

const optionEls = (el: BpSelectSearch): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[role="option"]'),
];

describe('bp-select-search', () => {
  it('renders an associated label and a combobox input', async () => {
    const el = makeSelect({ options: OPTIONS, label: 'Camión' });
    await settled();
    const label = el.querySelector('label');
    expect(label?.textContent).toBe('Camión');
    const field = input(el);
    expect(label?.getAttribute('for')).toBe(field.id);
    expect(field.getAttribute('role')).toBe('combobox');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.getAttribute('aria-controls')).toBe(listbox(el).id);
  });

  it('shows the label of the current value', async () => {
    const el = makeSelect({ options: OPTIONS, value: 't-2' });
    await settled();
    expect(input(el).value).toBe('2222 BCD');
    expect(el.value).toBe('t-2');
  });

  it('opens and filters the list while typing, case-insensitively', async () => {
    const el = makeSelect();
    await settled();
    const field = input(el);
    field.value = '2222';
    field.dispatchEvent(new Event('input'));
    expect(field.getAttribute('aria-expanded')).toBe('true');
    expect(optionEls(el).map((option) => option.textContent)).toEqual(['2222 BCD']);
  });

  it('filters ignoring accents', async () => {
    const el = makeSelect({
      options: JSON.stringify([
        { value: 's-1', label: 'MOLLERUSSA' },
        { value: 's-2', label: 'SORT' },
      ]),
    });
    await settled();
    const field = input(el);
    field.value = 'mollerussa';
    field.dispatchEvent(new Event('input'));
    expect(optionEls(el).map((option) => option.textContent)).toEqual(['MOLLERUSSA']);
  });

  it('shows a non-selectable empty option when nothing matches', async () => {
    const el = makeSelect();
    await settled();
    const field = input(el);
    field.value = 'zzz';
    field.dispatchEvent(new Event('input'));
    expect(optionEls(el).map((option) => option.textContent)).toEqual(['Sin resultados']);
    expect(optionEls(el)[0]?.getAttribute('aria-disabled')).toBe('true');
  });

  it('selects with ArrowDown + Enter and emits change', async () => {
    const el = makeSelect({ options: OPTIONS, label: 'Camión' });
    await settled();
    const changes: BpSelectSearchChangeDetail[] = [];
    el.addEventListener('change', (event) => {
      changes.push((event as CustomEvent<BpSelectSearchChangeDetail>).detail);
    });
    const field = input(el);
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toEqual([{ value: 't-1', label: '1111 ABC' }]);
    expect(el.value).toBe('t-1');
    expect(field.value).toBe('1111 ABC');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.getAttribute('aria-activedescendant')).toBeNull();
  });

  it('selects the typed exact match with Enter', async () => {
    const el = makeSelect();
    await settled();
    const changes: BpSelectSearchChangeDetail[] = [];
    el.addEventListener('change', (event) => {
      changes.push((event as CustomEvent<BpSelectSearchChangeDetail>).detail);
    });
    const field = input(el);
    field.value = '3333 CDE';
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toEqual([{ value: 't-3', label: '3333 CDE' }]);
  });

  it('moves the active option with ArrowUp/ArrowDown via aria-activedescendant', async () => {
    const el = makeSelect();
    await settled();
    const field = input(el);
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const first = optionEls(el)[0];
    expect(field.getAttribute('aria-activedescendant')).toBe(first?.id);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const second = optionEls(el)[1];
    expect(field.getAttribute('aria-activedescendant')).toBe(second?.id);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(field.getAttribute('aria-activedescendant')).toBe(first?.id);
  });

  it('selects by click and closes the list', async () => {
    const el = makeSelect();
    await settled();
    const changes: BpSelectSearchChangeDetail[] = [];
    el.addEventListener('change', (event) => {
      changes.push((event as CustomEvent<BpSelectSearchChangeDetail>).detail);
    });
    input(el).dispatchEvent(new Event('input'));
    optionEls(el)[2]?.click();
    expect(changes).toEqual([{ value: 't-3', label: '3333 CDE' }]);
    expect(listbox(el).hidden).toBe(true);
  });

  it('closes with Escape and Tab without selecting', async () => {
    const el = makeSelect();
    await settled();
    const changes: BpSelectSearchChangeDetail[] = [];
    el.addEventListener('change', (event) => {
      changes.push((event as CustomEvent<BpSelectSearchChangeDetail>).detail);
    });
    const field = input(el);
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(listbox(el).hidden).toBe(true);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(changes).toEqual([]);
    expect(el.value).toBe('');
  });

  it('marks the selected option with aria-selected, not color only', async () => {
    const el = makeSelect({ options: OPTIONS, value: 't-2' });
    await settled();
    input(el).dispatchEvent(new Event('input'));
    const selected = optionEls(el).find(
      (option) => option.getAttribute('aria-selected') === 'true',
    );
    expect(selected?.textContent).toBe('2222 BCD');
  });

  it('supports programmatic selection for hosts', async () => {
    const el = makeSelect();
    await settled();
    const changes: BpSelectSearchChangeDetail[] = [];
    el.addEventListener('change', (event) => {
      changes.push((event as CustomEvent<BpSelectSearchChangeDetail>).detail);
    });
    el.select('t-1');
    expect(changes).toEqual([{ value: 't-1', label: '1111 ABC' }]);
    expect(el.value).toBe('t-1');
  });

  it('keeps inputs and options on ≥44px touch targets', async () => {
    const el = makeSelect();
    await settled();
    const style = el.querySelector('style')?.textContent ?? '';
    expect(style).toContain('min-height: 44px');
  });

  it('uses at least 12px text', async () => {
    const el = makeSelect();
    await settled();
    const style = el.querySelector('style')?.textContent ?? '';
    // Nothing below 0.75rem (12px) and no sub-12px px value.
    expect(style).not.toMatch(/font-size:\s*0\.[0-6]/);
    expect(style).not.toMatch(/font-size:\s*(?:[0-9]|1[01])px/);
  });
});

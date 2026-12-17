// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import './bp-select-search.js';
import type { BpSelectSearch, BpSelectSearchOption } from './bp-select-search.js';

const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const OPTIONS: readonly BpSelectSearchOption[] = [
  { value: 'a', label: 'Alicante' },
  { value: 'b', label: 'Barcelona' },
  { value: 'c', label: 'Cáceres' },
];

let el: BpSelectSearch | null = null;

function makeSelect(): BpSelectSearch {
  const select = document.createElement('bp-select-search') as BpSelectSearch;
  select.options = OPTIONS;
  document.body.append(select);
  el = select;
  return select;
}

function inputOf(select: BpSelectSearch): HTMLInputElement {
  const input = select.querySelector<HTMLInputElement>('input[role="combobox"]');
  if (!input) throw new Error('missing combobox input');
  return input;
}

function visibleOptions(select: BpSelectSearch): string[] {
  return [...select.querySelectorAll('[role="option"]:not([hidden])')].map(
    (option) => option.textContent ?? '',
  );
}

afterEach(() => {
  el?.remove();
  el = null;
});

describe('bp-select-search', () => {
  it('renders a labelled combobox closed by default', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('autocomplete')).toBe('off');
    const label = select.querySelector('label');
    expect(label?.textContent).toContain('Selecciona');
    expect(visibleOptions(select)).toEqual([]);
  });

  it('opens and filters options as the user types', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    input.value = 'ba';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(visibleOptions(select)).toEqual(['Barcelona']);
  });

  it('matches accents case-insensitively', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    input.value = 'caceres';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(visibleOptions(select)).toEqual(['Cáceres']);
  });

  it('selects with ArrowDown + Enter and emits a typed change event', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    const events: { value: string; label: string }[] = [];
    select.addEventListener('change', (event) => {
      events.push((event as CustomEvent<{ value: string; label: string }>).detail);
    });

    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settled();
    expect(visibleOptions(select)).toEqual(['Alicante', 'Barcelona', 'Cáceres']);
    expect(input.getAttribute('aria-activedescendant')).toBeTruthy();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settled();

    expect(events[0]).toEqual({ value: 'b', label: 'Barcelona' });
    expect(input.value).toBe('Barcelona');
    expect(select.value).toBe('b');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(visibleOptions(select)).toEqual([]);
  });

  it('selects an option with the pointer', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    input.value = 'ceres';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    const option = select.querySelector<HTMLElement>('[role="option"]:not([hidden])');
    if (!option) throw new Error('missing option');
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    option.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settled();
    expect(select.value).toBe('c');
    expect(input.value).toBe('Cáceres');
  });

  it('closes with Escape without changing the value', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settled();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(select.value).toBe('');
  });

  it('preselects through the value property', async () => {
    const select = makeSelect();
    select.value = 'b';
    await settled();
    expect(inputOf(select).value).toBe('Barcelona');
    expect(select.value).toBe('b');
  });

  it('marks the active option with aria-selected', async () => {
    const select = makeSelect();
    await settled();
    const input = inputOf(select);
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settled();
    const active = select.querySelector('[role="option"][aria-selected="true"]');
    expect(active?.textContent).toBe('Alicante');
  });
});

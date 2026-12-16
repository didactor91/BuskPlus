// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-tabs.js';
import type { BpTabs, TabItem } from './bp-tabs.js';

const ITEMS: readonly TabItem[] = [
  { value: 'tiendas', label: 'Tiendas' },
  { value: 'ruta', label: 'Mi Ruta' },
  { value: 'plan', label: 'Plan' },
];

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeTabs(items: readonly TabItem[] = ITEMS, value?: string): BpTabs {
  const el = document.createElement('bp-tabs') as BpTabs;
  el.setAttribute('items', JSON.stringify(items));
  if (value !== undefined) el.setAttribute('value', value);
  document.body.append(el);
  return el;
}

function tabButtons(tabs: BpTabs): HTMLButtonElement[] {
  const root = tabs.shadowRoot;
  if (!root) throw new Error('no shadow root');
  return [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
}

function selected(tabs: BpTabs): HTMLButtonElement {
  const btn = tabButtons(tabs).find((b) => b.getAttribute('aria-selected') === 'true');
  if (!btn) throw new Error('no selected tab');
  return btn;
}

function activeIndex(tabs: BpTabs): number {
  const index = tabButtons(tabs).findIndex((b) => b.getAttribute('tabindex') === '0');
  if (index === -1) throw new Error('no roving tab');
  return index;
}

describe('bp-tabs', () => {
  it('renders a tablist with one tab per item', async () => {
    const tabs = makeTabs();
    await settled();
    const root = tabs.shadowRoot;
    const list = root?.querySelector('[role="tablist"]');
    expect(list).not.toBeNull();
    const buttons = tabButtons(tabs);
    expect(buttons.length).toBe(3);
    expect(buttons.map((b) => b.textContent)).toEqual(['Tiendas', 'Mi Ruta', 'Plan']);
    expect(buttons.every((b) => b.getAttribute('role') === 'tab')).toBe(true);
  });

  it('preselects the tab matching the value attribute', async () => {
    const tabs = makeTabs(ITEMS, 'ruta');
    await settled();
    expect(selected(tabs).textContent).toBe('Mi Ruta');
    expect(activeIndex(tabs)).toBe(1);
    expect(selected(tabs).getAttribute('tabindex')).toBe('0');
  });

  it('selects the first tab by default', async () => {
    const tabs = makeTabs();
    await settled();
    expect(selected(tabs).textContent).toBe('Tiendas');
  });

  it('emits change with the clicked value and updates selection', async () => {
    const tabs = makeTabs();
    await settled();
    const events: string[] = [];
    tabs.addEventListener('change', (event) => {
      events.push((event as CustomEvent<{ value: string }>).detail.value);
    });
    const target = tabButtons(tabs)[2];
    if (target === undefined) throw new Error('missing third tab');
    target.click();
    expect(events).toEqual(['plan']);
    expect(selected(tabs).textContent).toBe('Plan');
  });

  it('moves selection with ArrowRight and ArrowLeft keys', async () => {
    const tabs = makeTabs();
    await settled();
    const events: string[] = [];
    tabs.addEventListener('change', (event) => {
      events.push((event as CustomEvent<{ value: string }>).detail.value);
    });
    const buttons = tabButtons(tabs);
    const first = buttons[0];
    if (first === undefined) throw new Error('missing first tab');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Mi Ruta');
    expect(activeIndex(tabs)).toBe(1);
    const second = buttons[1];
    if (second === undefined) throw new Error('missing second tab');
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Tiendas');
    expect(activeIndex(tabs)).toBe(0);
    await settled();
    expect(events).toEqual(['ruta', 'tiendas']);
  });

  it('wraps around from first tab to last and back', async () => {
    const tabs = makeTabs();
    await settled();
    const buttons = tabButtons(tabs);
    const first = buttons[0];
    const last = buttons[2];
    if (first === undefined || last === undefined) throw new Error('missing edge tabs');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Plan');
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Tiendas');
  });

  it('jumps to first and last tabs with Home and End keys', async () => {
    const tabs = makeTabs(ITEMS, 'ruta');
    await settled();
    expect(activeIndex(tabs)).toBe(1);
    const middle = tabButtons(tabs)[1];
    if (middle === undefined) throw new Error('missing middle tab');
    middle.focus();
    middle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Plan');
    const last = tabButtons(tabs)[2];
    if (last === undefined) throw new Error('missing last tab');
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(selected(tabs).textContent).toBe('Tiendas');
  });

  it('keeps selection semantics as the only state cues', async () => {
    const tabs = makeTabs(ITEMS, 'plan');
    await settled();
    const buttons = tabButtons(tabs);
    expect(buttons.filter((b) => b.getAttribute('aria-selected') === 'true').length).toBe(1);
    expect(selected(tabs).getAttribute('aria-selected')).toBe('true');
    expect(buttons.filter((b) => b.getAttribute('tabindex') === '-1').length).toBe(2);
  });

  it('renders no tabs for malformed items instead of throwing', async () => {
    const tabs = makeTabs([{ value: '', label: '' }], 'x');
    await settled();
    expect(tabButtons(tabs).length).toBe(0);
  });
});

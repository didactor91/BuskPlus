// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-store-list.js';
import type { BpStoreList } from './bp-store-list.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeList(): BpStoreList {
  const el = document.createElement('bp-store-list') as BpStoreList;
  document.body.append(el);
  return el;
}

function query<T extends Element>(list: BpStoreList, selector: string): T {
  const node = list.querySelector<T>(selector);
  if (!node) throw new Error(`missing ${selector}`);
  return node;
}

function visibleCards(list: BpStoreList): number {
  return [...list.querySelectorAll('bp-store-card')].filter(
    (card) => !(card as HTMLElement).hidden,
  ).length;
}

function search(list: BpStoreList, text: string): void {
  const input = query<HTMLInputElement>(list, 'input[type="search"]');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('bp-store-list', () => {
  it('renders a labelled search field and every shop by default', async () => {
    const list = makeList();
    await settled();
    const input = query<HTMLInputElement>(list, 'input[type="search"]');
    expect(input.getAttribute('id')).toBeTruthy();
    const label = list.querySelector(`label[for="${input.getAttribute('id') ?? ''}"]`);
    expect(label?.textContent).toContain('nombre, ID o ciudad');
    expect(visibleCards(list)).toBe(93);
    expect(query(list, '.count').textContent).toBe('93 tiendas');
    expect((query(list, '.empty') as HTMLElement).hidden).toBe(true);
  });

  it('filters by shop ID and updates the result count', async () => {
    const list = makeList();
    await settled();
    search(list, 'b5');
    await settled();
    expect(visibleCards(list)).toBe(1);
    expect(query(list, '.count').textContent).toBe('1 resultado');
    expect((query(list, '.empty') as HTMLElement).hidden).toBe(true);
  });

  it('filters by city', async () => {
    const list = makeList();
    await settled();
    search(list, 'cambrils');
    await settled();
    expect(visibleCards(list)).toBe(2);
  });

  it('shows the empty state when nothing matches and recovers after clearing', async () => {
    const list = makeList();
    await settled();
    search(list, 'zzzz');
    await settled();
    const empty = query(list, '.empty') as HTMLElement;
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toContain('Sin resultados para «zzzz»');
    expect(query(list, '.count').textContent).toBe('0 resultados');
    expect(visibleCards(list)).toBe(0);
    const clear = query<HTMLButtonElement>(list, 'button.clear');
    expect(clear.hidden).toBe(false);
    clear.click();
    await settled();
    expect((query(list, '.empty') as HTMLElement).hidden).toBe(true);
    expect(visibleCards(list)).toBe(93);
  });

  it('announces result counts through a live status region', async () => {
    const list = makeList();
    await settled();
    expect(query(list, '.count').getAttribute('role')).toBe('status');
    expect(query(list, '.count').getAttribute('aria-live')).toBe('polite');
  });
});

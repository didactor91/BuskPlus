// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import '../../app/views/admin-view.js';
import type { AdminFetchLike } from './admin-data.js';
import type { BpAdminView } from '../../app/views/admin-view.js';

const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const CLIENT_ROWS: readonly Record<string, unknown>[] = Array.from({ length: 12 }, (_, index) => ({
  id: `c${index}`,
  name: `Client ${index}`,
  createdAt: '2026-03-01T10:00:00.000Z',
}));

const TRUCK_ROWS: readonly Record<string, unknown>[] = [
  { id: 't1', plate: '1234-AAA', alias: null, active: true },
];

let el: BpAdminView | null = null;

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeView(fetchImpl?: AdminFetchLike): BpAdminView {
  const view = document.createElement('bp-admin-view') as BpAdminView;
  if (fetchImpl) view.fetchImpl = fetchImpl;
  document.body.append(view);
  el = view;
  return view;
}

function dataTableOf(view: BpAdminView): HTMLElement {
  const table = view.querySelector<HTMLElement>('bp-data-table');
  if (!table) throw new Error('missing bp-data-table');
  return table;
}

function selectorOf(view: BpAdminView): HTMLElement {
  const selector = view.querySelector<HTMLElement>('bp-select-search');
  if (!selector) throw new Error('missing bp-select-search');
  return selector;
}

function dataCells(table: HTMLElement): string[] {
  return [...table.querySelectorAll('tbody td:not(.bp-cell-actions)')].map((cell) =>
    (cell.textContent ?? '').trim(),
  );
}

afterEach(() => {
  el?.remove();
  el = null;
});

describe('bp-admin-view', () => {
  it('renders the heading, the section selector and rows from the fetch', async () => {
    const calls: string[] = [];
    const fetchImpl: AdminFetchLike = async (url: string) => {
      calls.push(url);
      return jsonResponse({ items: CLIENT_ROWS, total: CLIENT_ROWS.length });
    };
    const view = makeView(fetchImpl);
    await settled();
    await settled();

    expect(view.querySelector('h2')?.textContent).toBe('Admin');
    expect(view.querySelector('h2')?.hasAttribute('data-focus')).toBe(true);
    const selector = selectorOf(view);
    const options = JSON.parse(selector.getAttribute('options') ?? '[]') as { value: string }[];
    expect(options.map((option) => option.value)).toEqual([
      'clients',
      'trucks',
      'users',
      'stores',
      'facilities',
      'refuels',
    ]);
    expect(calls[0]).toContain('/api/v1/admin/clients');
    // Pagination: 12 rows split into pages of ten.
    const table = dataTableOf(view);
    expect(table.querySelectorAll('tbody tr[data-row]').length).toBe(10);
    expect(table.querySelector('.bp-page-status')?.textContent).toContain('Página 1 de 2');
  });

  it('refetches and swaps columns when the section changes', async () => {
    const calls: string[] = [];
    const fetchImpl: AdminFetchLike = async (url: string) => {
      calls.push(url);
      const trucks = url.includes('/admin/trucks');
      return jsonResponse({
        items: trucks ? TRUCK_ROWS : CLIENT_ROWS,
        total: trucks ? TRUCK_ROWS.length : CLIENT_ROWS.length,
      });
    };
    const view = makeView(fetchImpl);
    await settled();
    await settled();

    const selector = selectorOf(view);
    selector.dispatchEvent(
      new CustomEvent('change', { detail: { value: 'trucks', label: 'Camiones' }, bubbles: true }),
    );
    await settled();
    await settled();

    expect(calls.at(-1)).toContain('/api/v1/admin/trucks');
    const table = dataTableOf(view);
    expect(
      [...table.querySelectorAll('thead th')].some((th) => th.textContent?.includes('Matrícula')),
    ).toBe(true);
    expect(dataCells(table)).toEqual(['1234-AAA', '', 'Sí']);
  });

  it('filters and paginates through the data table', async () => {
    const fetchImpl: AdminFetchLike = async () =>
      jsonResponse({ items: CLIENT_ROWS, total: CLIENT_ROWS.length });
    const view = makeView(fetchImpl);
    await settled();
    await settled();

    const table = dataTableOf(view);
    const input = table.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) throw new Error('missing filter input');
    input.value = 'Client 1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();

    // Client 1 and Client 10/11 (substring match).
    const rows = [...table.querySelectorAll('tbody tr[data-row]')];
    expect(rows.length).toBe(3);
    const next = table.querySelector<HTMLButtonElement>('button.bp-next');
    expect(next?.disabled).toBe(true);
  });

  it('surfaces the edited row through a polite status', async () => {
    const fetchImpl: AdminFetchLike = async () =>
      jsonResponse({ items: CLIENT_ROWS, total: CLIENT_ROWS.length });
    const view = makeView(fetchImpl);
    await settled();
    await settled();

    const button = view.querySelector<HTMLButtonElement>('tbody button.bp-edit');
    if (!button) throw new Error('missing edit button');
    button.click();
    await settled();
    const status = view.querySelector('.bp-admin-status');
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.textContent).toContain('Client 0');
  });

  it('shows an accessible error when the fetch fails', async () => {
    const fetchImpl: AdminFetchLike = async () => {
      throw new Error('offline');
    };
    const view = makeView(fetchImpl);
    await settled();
    await settled();

    const error = view.querySelector('.bp-admin-error');
    expect(error?.getAttribute('role')).toBe('status');
    expect(error?.textContent).toContain('No se pudieron cargar');
    expect(view.querySelectorAll('tbody tr[data-row]').length).toBe(0);
  });
});

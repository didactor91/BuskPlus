// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import './bp-data-table.js';
import type { BpDataTable, BpDataTableColumn, BpDataTableRow } from './bp-data-table.js';

const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const COLUMNS: readonly BpDataTableColumn[] = [
  { key: 'name', label: 'Nombre' },
  { key: 'km', label: 'Km' },
];

const ROWS: readonly BpDataTableRow[] = [
  { id: 'r2', name: 'Bravo', km: 200 },
  { id: 'r1', name: 'alpha', km: 100 },
  { id: 'r3', name: 'Charlie', km: 150 },
];

let el: BpDataTable | null = null;

function makeTable(rows: readonly BpDataTableRow[] = ROWS): BpDataTable {
  const table = document.createElement('bp-data-table') as BpDataTable;
  table.columns = COLUMNS;
  table.rows = rows;
  document.body.append(table);
  el = table;
  return table;
}

function dataCells(table: BpDataTable): string[] {
  const texts: string[] = [];
  for (const cell of table.querySelectorAll('tbody td:not(.bp-cell-actions)')) {
    texts.push((cell.textContent ?? '').trim());
  }
  return texts;
}

function visibleRowCount(table: BpDataTable): number {
  return table.querySelectorAll('tbody tr[data-row]').length;
}

function headerCell(table: BpDataTable, key: string): HTMLTableCellElement {
  const th = table.querySelector<HTMLTableCellElement>(`thead th[data-key="${key}"]`);
  if (!th) throw new Error(`missing header for ${key}`);
  return th;
}

function filterInput(table: BpDataTable): HTMLInputElement {
  const input = table.querySelector<HTMLInputElement>('input[type="search"]');
  if (!input) throw new Error('missing filter input');
  return input;
}

afterEach(() => {
  el?.remove();
  el = null;
});

describe('bp-data-table · rendering', () => {
  it('renders header cells with scope, labels and every row cell', async () => {
    const table = makeTable();
    await settled();
    for (const th of table.querySelectorAll('thead th[data-key]')) {
      expect(th.getAttribute('scope')).toBe('col');
    }
    expect(headerCell(table, 'name').textContent).toContain('Nombre');
    expect(headerCell(table, 'km').textContent).toContain('Km');
    expect(visibleRowCount(table)).toBe(3);
    expect(dataCells(table)).toEqual(['Bravo', '200', 'alpha', '100', 'Charlie', '150']);
  });

  it('exposes a labelled scroll region so the page never scrolls sideways', async () => {
    const table = makeTable();
    await settled();
    const region = table.querySelector('.bp-table-region');
    expect(region?.getAttribute('role')).toBe('region');
    expect(region?.getAttribute('tabindex')).toBe('0');
    expect(region?.getAttribute('aria-label')).toBeTruthy();
  });

  it('announces counts and page through a polite live status', async () => {
    const table = makeTable();
    await settled();
    const status = table.querySelector('.bp-status');
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toContain('3');
  });
});

describe('bp-data-table · sorting', () => {
  it('toggles ascending → descending and keeps aria-sort in sync', async () => {
    const table = makeTable();
    await settled();
    const kmHeader = headerCell(table, 'km');
    const sortButton = kmHeader.querySelector('button');
    if (!sortButton) throw new Error('missing sort button');

    const events: { key: string; dir: string }[] = [];
    table.addEventListener('sort', (event) => {
      events.push((event as CustomEvent<{ key: string; dir: string }>).detail);
    });

    sortButton.click();
    await settled();
    expect(kmHeader.getAttribute('aria-sort')).toBe('ascending');
    expect(events[0]).toEqual({ key: 'km', dir: 'asc' });
    expect(dataCells(table)).toEqual(['alpha', '100', 'Charlie', '150', 'Bravo', '200']);

    sortButton.click();
    await settled();
    expect(kmHeader.getAttribute('aria-sort')).toBe('descending');
    expect(events[1]).toEqual({ key: 'km', dir: 'desc' });
    expect(dataCells(table)).toEqual(['Bravo', '200', 'Charlie', '150', 'alpha', '100']);

    // The other header is not marked as sorted.
    expect(headerCell(table, 'name').hasAttribute('aria-sort')).toBe(false);
  });

  it('sorts with the keyboard (Enter on the header button)', async () => {
    const table = makeTable();
    await settled();
    const sortButton = headerCell(table, 'name').querySelector('button');
    if (!sortButton) throw new Error('missing sort button');
    sortButton.focus();
    const events: unknown[] = [];
    table.addEventListener('sort', (event) => {
      events.push((event as CustomEvent).detail);
    });
    sortButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settled();
    expect(events[0]).toEqual({ key: 'name', dir: 'asc' });
    expect(headerCell(table, 'name').getAttribute('aria-sort')).toBe('ascending');
  });
});

describe('bp-data-table · filtering', () => {
  it('filters rows locally and emits the filter event', async () => {
    const table = makeTable();
    await settled();
    const events: { query: string }[] = [];
    table.addEventListener('filter', (event) => {
      events.push((event as CustomEvent<{ query: string }>).detail);
    });

    const input = filterInput(table);
    input.value = 'alp';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();

    expect(events[0]).toEqual({ query: 'alp' });
    expect(visibleRowCount(table)).toBe(1);
    expect(dataCells(table)).toEqual(['alpha', '100']);
  });

  it('is case-insensitive and recovers when the query is cleared', async () => {
    const table = makeTable();
    await settled();
    const input = filterInput(table);
    input.value = 'BRAVO';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(visibleRowCount(table)).toBe(1);

    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(visibleRowCount(table)).toBe(3);
  });

  it('shows an empty state instead of an empty grid', async () => {
    const table = makeTable();
    await settled();
    const input = filterInput(table);
    input.value = 'nada-que-ver';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(visibleRowCount(table)).toBe(0);
    const empty = table.querySelector('.bp-empty');
    expect(empty?.textContent).toContain('Sin resultados');
  });
});

describe('bp-data-table · pagination', () => {
  it('splits rows into pages of ten with a live page status', async () => {
    const many: BpDataTableRow[] = Array.from({ length: 25 }, (_, index) => ({
      id: `p${index}`,
      name: `Fila ${index}`,
      km: index,
    }));
    const table = makeTable(many);
    await settled();

    const status = table.querySelector('.bp-page-status');
    expect(status?.textContent).toContain('Página 1 de 3');
    expect(visibleRowCount(table)).toBe(10);

    const next = table.querySelector<HTMLButtonElement>('button.bp-next');
    if (!next) throw new Error('missing next button');
    next.click();
    await settled();
    expect(status?.textContent).toContain('Página 2 de 3');
    expect(table.querySelectorAll('tbody tr[data-row] td')[0]?.textContent).toContain('Fila 10');

    next.click();
    await settled();
    expect(status?.textContent).toContain('Página 3 de 3');
    expect(visibleRowCount(table)).toBe(5);
    expect(next.disabled).toBe(true);

    const prev = table.querySelector<HTMLButtonElement>('button.bp-prev');
    if (!prev) throw new Error('missing prev button');
    prev.click();
    await settled();
    expect(status?.textContent).toContain('Página 2 de 3');
    expect(next.disabled).toBe(false);
  });

  it('disables the previous button on the first page', async () => {
    const table = makeTable();
    await settled();
    const prev = table.querySelector<HTMLButtonElement>('button.bp-prev');
    expect(prev?.disabled).toBe(true);
  });

  it('returns to page 1 when the filter changes', async () => {
    const many: BpDataTableRow[] = Array.from({ length: 15 }, (_, index) => ({
      id: `q${index}`,
      name: `Fila ${index}`,
      km: index,
    }));
    const table = makeTable(many);
    await settled();
    const next = table.querySelector<HTMLButtonElement>('button.bp-next');
    next?.click();
    await settled();

    const input = filterInput(table);
    input.value = 'Fila 1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    expect(table.querySelector('.bp-page-status')?.textContent).toContain('Página 1 de');
  });
});

describe('bp-data-table · keyboard navigation', () => {
  it('moves focus between cells with the arrow keys', async () => {
    const table = makeTable();
    await settled();
    const cells = [...table.querySelectorAll<HTMLElement>('tbody td[tabindex]')];
    expect(cells.length).toBeGreaterThan(4);
    const first = cells[0];
    if (!first) throw new Error('missing first cell');
    first.focus();
    expect(document.activeElement).toBe(first);

    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(cells[1]);

    cells[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(cells[3]);
  });

  it('emits edit from the row action button', async () => {
    const table = makeTable();
    await settled();
    const events: unknown[] = [];
    table.addEventListener('edit', (event) => {
      events.push((event as CustomEvent<{ row: BpDataTableRow }>).detail);
    });
    const button = table.querySelector<HTMLButtonElement>('tbody button.bp-edit');
    if (!button) throw new Error('missing edit button');
    button.click();
    await settled();
    expect(events[0]).toEqual({ row: ROWS[0] });
  });
});

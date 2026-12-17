/**
 * bp-data-table: admin table with local filtering, sorting and pagination
 * (TDD §5.2, T-210). Light DOM because it hosts form controls (the search
 * input); all styles are namespaced under `bp-data-table`.
 *
 * - `columns` / `rows` are set as properties (JSON attributes also work).
 * - Sortable headers toggle asc → desc, keep `aria-sort` in sync and emit
 *   `sort` ({ key, dir }) so the host can refetch if it pages server-side.
 * - The filter input emits `filter` ({ query }) and filters locally.
 * - Rows paginate locally in pages of ten; `edit` ({ row }) is emitted by
 *   each row action button.
 * - The table lives inside a focusable scroll region so a 360 px viewport
 *   never scrolls the page sideways.
 */

import { BaseElement } from '../../core/base-element.js';

const TAG = 'bp-data-table';
const PAGE_SIZE = 10;

export type BpDataTableCell = string | number | boolean | null;

export interface BpDataTableColumn {
  readonly key: string;
  readonly label: string;
  readonly sortable?: boolean;
  readonly format?: (value: BpDataTableCell) => string;
}

export type BpDataTableRow = Readonly<Record<string, BpDataTableCell>>;

export interface BpDataTableSortDetail {
  readonly key: string;
  readonly dir: 'asc' | 'desc';
}

export interface BpDataTableFilterDetail {
  readonly query: string;
}

export interface BpDataTableEditDetail {
  readonly row: BpDataTableRow;
}

const STYLE = `
bp-data-table { display: block; }
bp-data-table .bp-toolbar { display: flex; gap: var(--gap); align-items: flex-end; margin-bottom: var(--gap); }
bp-data-table .bp-filter-label { display: grid; gap: 4px; font-weight: 600; font-size: 0.875rem; flex: 1; }
bp-data-table .bp-filter {
  min-height: 44px; padding: 10px 12px; font: inherit;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface); color: var(--text);
}
bp-data-table .bp-filter:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-data-table .bp-table-region {
  overflow-x: auto; max-width: 100%;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface);
}
bp-data-table .bp-table-region:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-data-table table { border-collapse: collapse; width: 100%; min-width: 480px; }
bp-data-table th, bp-data-table td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--line); font-size: 0.875rem; }
bp-data-table th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
bp-data-table th button {
  min-height: 44px; min-width: 44px; padding: 4px 8px; margin: -4px -8px;
  border: none; background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer;
}
bp-data-table th button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-data-table td[tabindex]:focus-visible { outline: 2px solid var(--accent-text); outline-offset: -2px; }
bp-data-table tbody tr:last-child td { border-bottom: none; }
bp-data-table button.bp-edit {
  min-height: 44px; min-width: 44px; padding: 6px 12px; font: inherit; font-weight: 600;
  border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface); color: var(--accent-text);
}
bp-data-table button.bp-edit:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-data-table .bp-status { margin: var(--gap) 0 0; color: var(--muted); font-size: 0.875rem; min-height: 24px; }
bp-data-table .bp-pager { display: flex; gap: var(--gap); align-items: center; margin-top: var(--gap); }
bp-data-table .bp-pager button {
  min-height: 44px; min-width: 44px; padding: 8px 14px; font: inherit; font-weight: 600;
  border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface);
}
bp-data-table .bp-pager button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-data-table .bp-pager button:disabled { opacity: 0.5; cursor: not-allowed; }
bp-data-table .bp-page-status { font-size: 0.875rem; color: var(--text); }
bp-data-table .bp-empty { padding: var(--pad); color: var(--muted); font-size: 0.875rem; }
`;

const noFormat = (value: BpDataTableCell): string => {
  if (value === null || value === undefined) return '';
  return String(value);
};

export class BpDataTable extends BaseElement {
  #columns: readonly BpDataTableColumn[] = [];
  #rows: readonly BpDataTableRow[] = [];
  #sortKey: string | null = null;
  #sortDir: 'asc' | 'desc' = 'asc';
  #query = '';
  #page = 1;
  #built = false;
  #theadKey = '';

  static get is(): string {
    return TAG;
  }

  get columns(): readonly BpDataTableColumn[] {
    return this.#columns;
  }

  set columns(value: readonly BpDataTableColumn[] | null) {
    this.#columns = value ?? [];
    this.#page = 1;
    this.#sortKey = null;
    this.#sortDir = 'asc';
    this.requestRender();
  }

  get rows(): readonly BpDataTableRow[] {
    return this.#rows;
  }

  set rows(value: readonly BpDataTableRow[] | null) {
    this.#rows = value ?? [];
    this.#page = 1;
    this.requestRender();
  }

  override connectedCallback(): void {
    if (!this.#built) {
      this.#build();
      this.#built = true;
    }
    super.connectedCallback();
  }

  #build(): void {
    const style = document.createElement('style');
    style.textContent = STYLE;

    const toolbar = document.createElement('div');
    toolbar.className = 'bp-toolbar';
    const label = document.createElement('label');
    label.className = 'bp-filter-label';
    label.textContent = 'Filtrar';
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'bp-filter';
    input.placeholder = 'Filtrar filas';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Filtrar filas de la tabla');
    label.append(input);
    toolbar.append(label);
    this.listen(input, 'input', () => {
      this.#query = input.value;
      this.#page = 1;
      this.requestRender();
      this.dispatchEvent(
        new CustomEvent<BpDataTableFilterDetail>('filter', {
          detail: { query: input.value },
          bubbles: true,
          composed: true,
        }),
      );
    });

    const region = document.createElement('div');
    region.className = 'bp-table-region';
    region.setAttribute('role', 'region');
    region.setAttribute('tabindex', '0');
    region.setAttribute('aria-label', 'Tabla de datos, desplazable horizontalmente');
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    thead.append(headRow);
    const tbody = document.createElement('tbody');
    table.append(thead, tbody);
    region.append(table);
    // Keyboard support for the header sort buttons and the cell grid.
    this.listen(thead, 'keydown', (event) => this.#onHeaderKeydown(event));
    this.listen(tbody, 'keydown', (event) => this.#onCellKeydown(event));

    const status = document.createElement('p');
    status.className = 'bp-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const pager = document.createElement('div');
    pager.className = 'bp-pager';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'bp-prev';
    prev.textContent = 'Anterior';
    prev.setAttribute('aria-label', 'Página anterior');
    const pageStatus = document.createElement('span');
    pageStatus.className = 'bp-page-status';
    pageStatus.setAttribute('aria-live', 'polite');
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'bp-next';
    next.textContent = 'Siguiente';
    next.setAttribute('aria-label', 'Página siguiente');
    pager.append(prev, pageStatus, next);
    this.listen(prev, 'click', () => {
      this.#page = Math.max(1, this.#page - 1);
      this.requestRender();
    });
    this.listen(next, 'click', () => {
      this.#page += 1;
      this.requestRender();
    });

    const empty = document.createElement('p');
    empty.className = 'bp-empty';
    empty.hidden = true;

    this.append(style, toolbar, region, status, pager, empty);
  }

  #onHeaderKeydown(event: Event): void {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== 'Enter' && keyEvent.key !== ' ') return;
    const target = keyEvent.target instanceof HTMLElement ? keyEvent.target : null;
    const button = target?.closest('button[data-sort-key]');
    if (!(button instanceof HTMLElement)) return;
    keyEvent.preventDefault();
    button.click();
  }

  #onCellKeydown(event: Event): void {
    const keyEvent = event as KeyboardEvent;
    const supported = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'];
    if (!supported.includes(keyEvent.key)) return;
    const target = keyEvent.target instanceof HTMLElement ? keyEvent.target : null;
    if (target === null || target.getAttribute('tabindex') === null) return;
    const cells = [...this.querySelectorAll<HTMLElement>('tbody td[tabindex]')];
    const index = cells.indexOf(target);
    if (index === -1) return;
    const columns = Math.max(1, this.#columns.length);
    let next: number | null = null;
    if (keyEvent.key === 'ArrowRight') next = Math.min(cells.length - 1, index + 1);
    if (keyEvent.key === 'ArrowLeft') next = Math.max(0, index - 1);
    if (keyEvent.key === 'ArrowDown') next = Math.min(cells.length - 1, index + columns);
    if (keyEvent.key === 'ArrowUp') next = Math.max(0, index - columns);
    if (next === null || next === index) return;
    keyEvent.preventDefault();
    cells[next]?.focus();
  }

  #filtered(): readonly BpDataTableRow[] {
    const needle = this.#query.trim().toLowerCase();
    if (needle === '') return this.#rows;
    return this.#rows.filter((row) =>
      this.#columns.some((column) => this.#cellText(row, column).toLowerCase().includes(needle)),
    );
  }

  #cellText(row: BpDataTableRow, column: BpDataTableColumn): string {
    const format = column.format ?? noFormat;
    return format(row[column.key] ?? null);
  }

  #sorted(rows: readonly BpDataTableRow[]): readonly BpDataTableRow[] {
    const key = this.#sortKey;
    if (key === null) return rows;
    const direction = this.#sortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const left = a[key];
      const right = b[key];
      if (typeof left === 'number' && typeof right === 'number') {
        return (left - right) * direction;
      }
      const leftText = left === null || left === undefined ? '' : String(left).toLowerCase();
      const rightText = right === null || right === undefined ? '' : String(right).toLowerCase();
      return leftText.localeCompare(rightText) * direction;
    });
  }

  #rebuildHead(): void {
    const key = JSON.stringify(this.#columns);
    const thead = this.querySelector('thead tr');
    if (!thead || key === this.#theadKey) return;
    this.#theadKey = key;
    thead.textContent = '';
    for (const column of this.#columns) {
      const th = document.createElement('th');
      th.setAttribute('scope', 'col');
      th.setAttribute('data-key', column.key);
      if (column.sortable === false) {
        th.textContent = column.label;
      } else {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-sort-key', column.key);
        button.textContent = column.label;
        button.setAttribute('aria-label', `Ordenar por ${column.label}`);
        this.listen(button, 'click', () => this.#toggleSort(column.key));
        th.append(button);
      }
      thead.append(th);
    }
  }

  #toggleSort(key: string): void {
    if (this.#sortKey === key) {
      this.#sortDir = this.#sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.#sortKey = key;
      this.#sortDir = 'asc';
    }
    this.#page = 1;
    this.requestRender();
    this.dispatchEvent(
      new CustomEvent<BpDataTableSortDetail>('sort', {
        detail: { key, dir: this.#sortDir },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render(): void {
    if (!this.#built) return;
    this.#rebuildHead();

    // aria-sort lives on the th elements, updated in place so header focus
    // survives a re-render.
    for (const th of this.querySelectorAll('thead th[data-key]')) {
      const key = th.getAttribute('data-key');
      if (key === this.#sortKey) {
        th.setAttribute('aria-sort', this.#sortDir === 'asc' ? 'ascending' : 'descending');
      } else {
        th.removeAttribute('aria-sort');
      }
    }

    const filtered = this.#filtered();
    const sorted = this.#sorted(filtered);
    const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
    const page = Math.min(this.#page, pages);
    this.#page = page;
    const slice = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const tbody = this.querySelector('tbody');
    if (tbody) {
      tbody.textContent = '';
      for (const row of slice) {
        tbody.append(this.#buildRow(row));
      }
    }

    const status = this.querySelector('.bp-status');
    if (status) {
      status.textContent = `${filtered.length} ${filtered.length === 1 ? 'resultado' : 'resultados'}`;
    }
    const pageStatus = this.querySelector('.bp-page-status');
    if (pageStatus) pageStatus.textContent = `Página ${page} de ${pages}`;
    const prev = this.querySelector<HTMLButtonElement>('button.bp-prev');
    if (prev) prev.disabled = page <= 1;
    const next = this.querySelector<HTMLButtonElement>('button.bp-next');
    if (next) next.disabled = page >= pages;

    const empty = this.querySelector('.bp-empty');
    if (empty instanceof HTMLElement) {
      empty.hidden = filtered.length > 0;
      empty.textContent = `Sin resultados para «${this.#query.trim()}»`;
    }
  }

  #buildRow(row: BpDataTableRow): HTMLTableRowElement {
    const tr = document.createElement('tr');
    tr.setAttribute('data-row', String(row['id'] ?? ''));
    for (const column of this.#columns) {
      const td = document.createElement('td');
      td.setAttribute('tabindex', '0');
      td.setAttribute('data-label', column.label);
      td.textContent = this.#cellText(row, column);
      tr.append(td);
    }
    const actions = document.createElement('td');
    actions.className = 'bp-cell-actions';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'bp-edit';
    edit.textContent = 'Editar';
    edit.setAttribute(
      'aria-label',
      `Editar fila ${this.#cellText(row, this.#columns[0] ?? { key: 'id', label: 'id' })}`,
    );
    this.listen(edit, 'click', () => {
      this.dispatchEvent(
        new CustomEvent<BpDataTableEditDetail>('edit', {
          detail: { row },
          bubbles: true,
          composed: true,
        }),
      );
    });
    actions.append(edit);
    tr.append(actions);
    return tr;
  }
}

customElements.define(TAG, BpDataTable);

/**
 * Admin view (T-210, RFC FR-A1/FR-A2): tables with filters, sorting and
 * pagination for clients, trucks, users, stores, facilities and refuels.
 * Light DOM so the router finds `[data-focus]` without crossing shadow
 * boundaries. Data comes from the admin GET list endpoints through the
 * typed client in `features/admin/admin-data.ts`; the fetch implementation
 * is injectable for tests.
 */

import { BaseElement } from '../../core/base-element.js';
import {
  createAdminApiClient,
  ADMIN_ENTITIES,
  type AdminApiClient,
  type AdminEntity,
  type AdminFetchLike,
} from '../../features/admin/admin-data.js';
import {
  ADMIN_ENTITY_DEFS,
  ADMIN_FETCH_LIMIT,
  entityDefOf,
} from '../../features/admin/admin-columns.js';
import '../../features/admin/bp-data-table.js';
import '../../features/admin/bp-select-search.js';
import type {
  BpDataTableCell,
  BpDataTable,
  BpDataTableRow,
} from '../../features/admin/bp-data-table.js';
import type { BpSelectSearch } from '../../features/admin/bp-select-search.js';

const TAG = 'bp-admin-view';

/** Converts an API row into table cells (arrays joined, nested objects skipped). */
function toTableCells(row: Readonly<Record<string, unknown>>): BpDataTableRow {
  const cells: Record<string, BpDataTableCell> = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'boolean' || typeof value === 'number' || value === null) {
      cells[key] = value;
    } else if (Array.isArray(value)) {
      cells[key] = value.map((item) => String(item)).join(', ');
    } else if (typeof value === 'string') {
      cells[key] = value;
    } else {
      cells[key] = null; // nested structures (e.g. docks) are not displayed
    }
  }
  return cells;
}

export class BpAdminView extends BaseElement {
  #entity: AdminEntity = 'clients';
  #client: AdminApiClient | null = null;
  #epoch = 0;

  /** Injectable fetch (tests); defaults to `globalThis.fetch`. */
  get fetchImpl(): AdminFetchLike {
    return this.#fetchImpl;
  }

  set fetchImpl(value: AdminFetchLike | undefined) {
    this.#fetchImpl = value ?? ((...args) => globalThis.fetch(...args));
    this.#client = null;
  }

  #fetchImpl: AdminFetchLike = (...args) => globalThis.fetch(...args);

  override connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';

    const heading = document.createElement('h2');
    heading.dataset['focus'] = '';
    heading.tabIndex = -1;
    heading.textContent = 'Admin';
    this.append(heading);

    const selector = document.createElement('bp-select-search') as BpSelectSearch;
    selector.className = 'bp-admin-section';
    selector.setAttribute(
      'options',
      JSON.stringify(ADMIN_ENTITY_DEFS.map((def) => ({ value: def.value, label: def.label }))),
    );
    selector.value = this.#entity;
    this.listen(selector, 'change', (event) => {
      const detail = (event as CustomEvent<{ value: string }>).detail;
      if (detail && (ADMIN_ENTITIES as readonly string[]).includes(detail.value)) {
        this.#entity = detail.value as AdminEntity;
        void this.#fetchRows();
      }
    });

    const table = document.createElement('bp-data-table') as BpDataTable;
    table.className = 'bp-admin-table';
    this.listen(table, 'edit', (event) => {
      const detail = (event as CustomEvent<{ row: BpDataTableRow }>).detail;
      if (!detail) return;
      this.#announceEdit(detail.row);
    });

    const status = document.createElement('p');
    status.className = 'bp-admin-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const error = document.createElement('p');
    error.className = 'bp-admin-error';
    error.setAttribute('role', 'status');
    error.hidden = true;

    this.append(selector, table, status, error);
    void this.#fetchRows();
  }

  #announceEdit(row: BpDataTableRow): void {
    const def = entityDefOf(this.#entity);
    const firstColumn = def?.columns[0];
    const label = def?.label ?? '';
    const value = firstColumn === undefined ? '' : String(row[firstColumn.key] ?? '');
    const status = this.querySelector('.bp-admin-status');
    if (status) {
      status.textContent = `Editar ${label} «${value}»`;
    }
  }

  async #fetchRows(): Promise<void> {
    if (this.#client === null) {
      this.#client = createAdminApiClient(this.#fetchImpl);
    }
    const epoch = this.#epoch + 1;
    this.#epoch = epoch;

    const error = this.querySelector('.bp-admin-error');
    const status = this.querySelector('.bp-admin-status');
    if (error instanceof HTMLElement) {
      error.hidden = true;
      error.textContent = '';
    }
    if (status) status.textContent = 'Cargando…';

    const table = this.querySelector('bp-data-table') as BpDataTable | null;
    if (!table) return;
    const def = entityDefOf(this.#entity);
    table.columns = def?.columns ?? [];
    table.rows = [];

    try {
      const page = await this.#client.list(this.#entity, { limit: ADMIN_FETCH_LIMIT });
      if (epoch !== this.#epoch) return;
      table.rows = page.items.map((item) =>
        toTableCells(item as Readonly<Record<string, unknown>>),
      );
      if (status) status.textContent = `${page.total} ${def?.label.toLowerCase() ?? 'filas'}`;
    } catch {
      if (epoch !== this.#epoch) return;
      table.rows = [];
      if (error instanceof HTMLElement) {
        error.hidden = false;
        error.textContent =
          'No se pudieron cargar los datos. Comprueba tu sesión e inténtalo de nuevo.';
      }
      if (status) status.textContent = '';
    }
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpAdminView);
}

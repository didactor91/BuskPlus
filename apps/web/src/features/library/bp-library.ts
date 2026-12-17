/**
 * bp-library: Guardadas — guardar, exportar, importar (TDD §5.2, T-023).
 * Inputs: `items` attribute (JSON saved-item summaries) and `message`
 * attribute (shared status). Outputs: `save` (route/plan snapshot request),
 * `export` (whole backup or one item, with the optional passphrase),
 * `import` (file text + passphrase) and `delete`. Forms are light DOM with
 * labels on every input, ≥44px targets and text ≥12px.
 */
import { BaseElement } from '../../core/base-element.js';
import type { SavedItemSummary } from './library-model.js';

const TAG = 'bp-library';

export interface BpLibrarySaveDetail {
  readonly kind: 'route' | 'plan';
}

export interface BpLibraryExportDetail {
  /** null = whole backup file; otherwise the item id. */
  readonly itemId: string | null;
  readonly passphrase: string;
}

export interface BpLibraryImportDetail {
  readonly text: string;
  readonly passphrase: string;
}

export interface BpLibraryDeleteDetail {
  readonly itemId: string;
}

const STYLE = `
bp-library { display: block; }
bp-library .section { border: 1px solid var(--line); border-radius: var(--r-m); background: var(--surface); padding: 12px; margin-bottom: 12px; }
bp-library .section > :first-child { margin-top: 0; }
bp-library .actions { display: flex; flex-wrap: wrap; gap: 8px; }
bp-library button {
  min-height: 44px; padding: 10px 14px; border-radius: var(--r-m);
  border: 1px solid var(--line); background: var(--surface); color: var(--text);
  font: inherit; font-size: 14px; font-weight: 650;
}
bp-library button:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-library label { display: block; font-size: 12px; color: var(--muted); margin: 8px 0 4px; }
bp-library input[type="password"], bp-library input[type="text"] {
  min-height: 44px; width: 100%; max-width: 280px; padding: 10px;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--bg); color: var(--text); font: inherit; font-size: 14px;
}
bp-library input:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-library ol { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
bp-library li[data-lib-item] {
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); padding: 10px 12px;
}
bp-library .name { font-weight: 700; margin: 0 0 2px; }
bp-library .meta { color: var(--muted); font-size: 12px; margin: 0 0 8px; }
bp-library [role="status"] { color: var(--muted); font-size: 14px; min-height: 1.4em; margin: 0 0 10px; }
`;

interface ItemMeta {
  readonly kindLabel: string;
  readonly when: string;
}

const metaFor = (item: SavedItemSummary): ItemMeta => {
  const kindLabel = item.kind === 'route' ? 'Ruta' : 'Plan';
  const when = new Date(item.at).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return { kindLabel, when };
};

export class BpLibrary extends BaseElement {
  #items: readonly SavedItemSummary[] = [];
  #message = '';
  #built = false;

  static get is(): string {
    return TAG;
  }

  get items(): readonly SavedItemSummary[] {
    return this.#items;
  }

  set items(value: readonly SavedItemSummary[]) {
    this.#items = Array.isArray(value) ? value : [];
    this.requestRender();
  }

  get message(): string {
    return this.#message;
  }

  set message(value: string) {
    this.#message = value;
    this.requestRender();
  }

  override connectedCallback(): void {
    if (!this.querySelector(':scope > style')) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      this.append(style);
    }
    if (!this.#built) {
      this.#build();
      this.#built = true;
    }
    super.connectedCallback();
  }

  #build(): void {
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.dataset.libraryStatus = '';

    const save = document.createElement('div');
    save.className = 'section';
    const saveTitle = document.createElement('h3');
    saveTitle.textContent = 'Guardar';
    saveTitle.style.fontSize = '14px';
    const saveActions = document.createElement('div');
    saveActions.className = 'actions';
    const saveRoute = this.#button('Guardar Mi Ruta', 'save-route');
    const savePlan = this.#button('Guardar Plan', 'save-plan');
    saveActions.append(saveRoute, savePlan);
    save.append(saveTitle, saveActions);

    const exportSection = document.createElement('div');
    exportSection.className = 'section';
    const exportTitle = document.createElement('h3');
    exportTitle.textContent = 'Exportar copia';
    exportTitle.style.fontSize = '14px';
    const exportLabel = document.createElement('label');
    exportLabel.textContent = 'Contraseña para cifrar (opcional)';
    exportLabel.htmlFor = `${TAG}-export-pass`;
    const exportPass = document.createElement('input');
    exportPass.type = 'password';
    exportPass.dataset.role = 'export-pass';
    exportPass.id = `${TAG}-export-pass`;
    exportPass.autocomplete = 'off';
    const exportActions = document.createElement('div');
    exportActions.className = 'actions';
    exportActions.append(this.#button('Exportar copia completa', 'export-backup'));
    exportSection.append(exportTitle, exportLabel, exportPass, exportActions);

    const importSection = document.createElement('div');
    importSection.className = 'section';
    const importTitle = document.createElement('h3');
    importTitle.textContent = 'Importar';
    importTitle.style.fontSize = '14px';
    const fileLabel = document.createElement('label');
    fileLabel.textContent = 'Archivo de copia o guardada (.json)';
    fileLabel.htmlFor = `${TAG}-import-file`;
    const file = document.createElement('input');
    file.type = 'file';
    file.dataset.role = 'import-file';
    file.id = `${TAG}-import-file`;
    file.accept = '.json,application/json,text/plain';
    const passLabel = document.createElement('label');
    passLabel.textContent = 'Contraseña (si la copia está cifrada)';
    passLabel.htmlFor = `${TAG}-import-pass`;
    const importPass = document.createElement('input');
    importPass.type = 'password';
    importPass.dataset.role = 'import-pass';
    importPass.id = `${TAG}-import-pass`;
    importPass.autocomplete = 'off';
    const importActions = document.createElement('div');
    importActions.className = 'actions';
    importActions.append(this.#button('Importar archivo', 'import'));
    importSection.append(importTitle, fileLabel, file, passLabel, importPass, importActions);

    const list = document.createElement('ol');
    list.setAttribute('aria-label', 'Guardadas');

    this.listen(saveActions, 'click', (event) => {
      const button =
        event.target instanceof Element ? event.target.closest('button[data-act]') : null;
      if (button === null) return;
      const kind = button.getAttribute('data-act') === 'save-route' ? 'route' : 'plan';
      this.dispatchEvent(
        new CustomEvent<BpLibrarySaveDetail>('save', {
          detail: { kind },
          bubbles: true,
          composed: true,
        }),
      );
    });
    this.listen(exportActions, 'click', (event) => {
      const button =
        event.target instanceof Element ? event.target.closest('button[data-act]') : null;
      if (button === null) return;
      this.dispatchEvent(
        new CustomEvent<BpLibraryExportDetail>('export', {
          detail: { itemId: null, passphrase: exportPass.value },
          bubbles: true,
          composed: true,
        }),
      );
    });
    this.listen(importActions, 'click', (event) => {
      const button =
        event.target instanceof Element ? event.target.closest('button[data-act]') : null;
      if (button === null) return;
      void this.#emitImport(file, importPass.value);
    });
    this.listen(list, 'click', (event) => {
      const button =
        event.target instanceof Element ? event.target.closest('button[data-act]') : null;
      if (button === null) return;
      const id = button.getAttribute('data-id') ?? '';
      const act = button.getAttribute('data-act');
      if (act === 'export-item') {
        this.dispatchEvent(
          new CustomEvent<BpLibraryExportDetail>('export', {
            detail: { itemId: id, passphrase: '' },
            bubbles: true,
            composed: true,
          }),
        );
      } else if (act === 'delete-item') {
        this.dispatchEvent(
          new CustomEvent<BpLibraryDeleteDetail>('delete', {
            detail: { itemId: id },
            bubbles: true,
            composed: true,
          }),
        );
      }
    });

    this.append(status, save, exportSection, importSection, list);
    this.renderNow();
  }

  async #emitImport(file: HTMLInputElement, passphrase: string): Promise<void> {
    const selected = file.files?.[0];
    if (selected === undefined || selected === null) return;
    const text =
      typeof selected.text === 'function'
        ? await selected.text()
        : await this.#readFallback(selected);
    this.dispatchEvent(
      new CustomEvent<BpLibraryImportDetail>('import', {
        detail: { text, passphrase },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #readFallback(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo.'));
      reader.readAsText(file);
    });
  }

  #button(label: string, act: string, id?: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.act = act;
    button.textContent = label;
    if (id !== undefined) button.dataset.id = id;
    return button;
  }

  override render(): void {
    const status = this.querySelector('[data-library-status]');
    if (status !== null) status.textContent = this.#message;
    const list = this.querySelector('ol');
    if (list === null) return;
    list.replaceChildren(
      ...this.#items.map((item) => {
        const li = document.createElement('li');
        li.dataset.libItem = '';
        const name = document.createElement('p');
        name.className = 'name';
        name.textContent = item.name;
        const meta = document.createElement('p');
        meta.className = 'meta';
        const info = metaFor(item);
        meta.textContent = `${info.kindLabel} · ${info.when}`;
        const actions = document.createElement('div');
        actions.className = 'actions';
        actions.append(this.#button('Exportar', 'export-item', item.id));
        const remove = this.#button('Borrar', 'delete-item', item.id);
        remove.setAttribute('aria-label', `Borrar «${item.name}»`);
        actions.append(remove);
        li.append(name, meta, actions);
        return li;
      }),
    );
  }
}

customElements.define(TAG, BpLibrary);

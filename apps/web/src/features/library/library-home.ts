/**
 * bp-library-home: Guardadas tab orchestration (T-023). Owns the library
 * store (IndexedDB `settings` adapter), a Mi Ruta store instance and the
 * plan store (IndexedDB `plans` adapter), wires `bp-library` to them and
 * builds/downloads the v11-compatible backup files, with optional
 * WebCrypto encryption (TDD §9). Light DOM so the router finds the heading.
 */
import { BaseElement } from '../../core/base-element.js';
import { createPlanStore } from '../plan/plan-store.js';
import { indexedDbPlanAdapter } from '../plan/plan-adapter.js';
import type { PlanWeek } from '../plan/plan-model.js';
import { createRouteStore } from '../route/route-store.js';
import { routeAdapter } from '../route/trips-adapter.js';
import { createLibraryStore } from './library-store.js';
import { indexedDbLibraryAdapter } from './library-adapter.js';
import { newSavedItemId, summarize, type SavedItem } from './library-model.js';
import {
  backupFileName,
  buildBackupPayload,
  buildItemPayload,
  parseBackupPayload,
  parseItemPayload,
} from './backup.js';
import { decryptJson, encryptJson, isEncryptedBackup } from './backup-crypto.js';
import './bp-library.js';
import type {
  BpLibrary,
  BpLibraryDeleteDetail,
  BpLibraryExportDetail,
  BpLibraryImportDetail,
  BpLibrarySaveDetail,
} from './bp-library.js';

const TAG = 'bp-library-home';

const STYLE = `
bp-library-home { display: block; }
bp-library-home .status { margin: 10px 0; color: var(--muted); font-size: 14px; min-height: 1.4em; }
`;

const defaultName = (prefix: string): string => {
  const date = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return `${prefix} · ${date}`;
};

/** v11 single-item file name: `buskplu-ruta-<slug>.json` / `buskplu-plan-<slug>.json`. */
const itemFileName = (item: SavedItem): string => {
  const slug =
    item.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'guardada';
  return `buskplu-${item.kind === 'route' ? 'ruta' : 'plan'}-${slug}.json`;
};

export class BpLibraryHome extends BaseElement {
  #libraryStore = createLibraryStore(indexedDbLibraryAdapter());
  #routeStore = createRouteStore(routeAdapter());
  #planStore = createPlanStore(indexedDbPlanAdapter());
  #built = false;

  static get is(): string {
    return TAG;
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
    this.#sync();
    super.connectedCallback();
    void this.#hydrate();
  }

  async #hydrate(): Promise<void> {
    await Promise.all([
      this.#libraryStore.hydrate(),
      this.#routeStore.hydrate(),
      this.#planStore.hydrate(),
    ]);
    this.#sync();
  }

  #build(): void {
    const status = document.createElement('p');
    status.className = 'status';
    status.dataset.libraryMessage = '';
    status.setAttribute('role', 'status');

    const library = document.createElement('bp-library') as BpLibrary;
    this.listen(library, 'save', (event) => {
      this.#onSave((event as CustomEvent<BpLibrarySaveDetail>).detail);
      this.#sync();
    });
    this.listen(library, 'export', (event) => {
      void this.#onExport((event as CustomEvent<BpLibraryExportDetail>).detail);
      this.#sync();
    });
    this.listen(library, 'import', (event) => {
      void this.#onImport((event as CustomEvent<BpLibraryImportDetail>).detail);
      this.#sync();
    });
    this.listen(library, 'delete', (event) => {
      this.#onDelete((event as CustomEvent<BpLibraryDeleteDetail>).detail);
      this.#sync();
    });

    this.append(status, library);
  }

  #onSave(detail: BpLibrarySaveDetail): void {
    const at = Date.now();
    const routeState = this.#routeStore.get();
    const plan: PlanWeek = this.#planStore.get();
    if (detail.kind === 'route') {
      if (routeState.trips.length === 0) {
        this.#message('No hay ningún viaje en Mi Ruta para guardar.');
        return;
      }
      const item: SavedItem = {
        id: newSavedItemId(),
        kind: 'route',
        name: defaultName('Mi Ruta'),
        at,
        data: { trips: routeState.trips },
      };
      this.#libraryStore.addItem(item);
      this.#message(`Guardada «${item.name}».`);
      return;
    }
    const hasEntries = Object.values(plan.entries).some((list) => list.length > 0);
    if (!hasEntries) {
      this.#message('El plan semanal está vacío: guarda alguna plantilla primero.');
      return;
    }
    const item: SavedItem = {
      id: newSavedItemId(),
      kind: 'plan',
      name: plan.name.trim() === '' ? defaultName('Plan') : plan.name,
      at,
      data: { name: plan.name, entries: plan.entries },
    };
    this.#libraryStore.addItem(item);
    this.#message(`Guardada «${item.name}».`);
  }

  async #onExport(detail: BpLibraryExportDetail): Promise<void> {
    try {
      let name: string;
      let payload: unknown;
      if (detail.itemId !== null) {
        const item = this.#libraryStore.get().items.find((entry) => entry.id === detail.itemId);
        if (item === undefined) {
          this.#message('La guardada ya no existe.');
          return;
        }
        name = itemFileName(item);
        payload = buildItemPayload(item);
      } else {
        name = backupFileName();
        payload = buildBackupPayload({
          route: this.#routeStore.get(),
          plan: this.#planStore.get(),
          library: this.#libraryStore.get(),
        });
      }
      let content: string;
      if (detail.passphrase.trim() === '') {
        content = JSON.stringify(payload, null, 1);
      } else {
        content = await encryptJson(payload, detail.passphrase);
      }
      this.#download(name, content);
      this.#message(
        detail.passphrase.trim() === ''
          ? `Archivo «${name}» generado.`
          : `Archivo «${name}» generado y cifrado.`,
      );
    } catch (error) {
      this.#message(error instanceof Error ? error.message : 'No se pudo exportar la copia.');
    }
  }

  async #onImport(detail: BpLibraryImportDetail): Promise<void> {
    let data: unknown;
    try {
      const asJson = JSON.parse(detail.text) as unknown;
      data = isEncryptedBackup(asJson) ? await decryptJson(detail.text, detail.passphrase) : asJson;
    } catch {
      this.#message('Contraseña incorrecta o archivo de copia no válido.');
      return;
    }
    if (typeof data !== 'string') {
      this.#applyParsed(JSON.stringify(data));
      return;
    }
    this.#applyParsed(data);
  }

  #applyParsed(raw: string): void {
    const backup = parseBackupPayload(raw);
    if (backup !== null) {
      this.#routeStore.set(() => backup.route);
      this.#planStore.set(() => backup.plan);
      this.#libraryStore.set(() => backup.library);
      const stops = backup.route.trips.reduce((count, trip) => count + trip.stops.length, 0);
      this.#message(
        `Copia restaurada: ${backup.route.trips.length} viajes · ${stops} paradas · ${backup.library.items.length} guardadas.`,
      );
      return;
    }
    const single = parseItemPayload(raw);
    if (single === null) {
      this.#message('Archivo no válido: no es una copia de BuskPlu.');
      return;
    }
    this.#libraryStore.addItem(single.item);
    this.#message(`Importada «${single.item.name}».`);
  }

  #onDelete(detail: BpLibraryDeleteDetail): void {
    this.#libraryStore.removeItem(detail.itemId);
    this.#message('Guardada borrada de este dispositivo.');
  }

  #message(text: string): void {
    const status = this.querySelector('[data-library-message]');
    if (status !== null) status.textContent = text;
  }

  #download(name: string, content: string): void {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    this.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  #sync(): void {
    const library = this.querySelector('bp-library') as BpLibrary | null;
    if (library === null) return;
    library.items = summarize(this.#libraryStore.get().items);
  }
}

customElements.define(TAG, BpLibraryHome);

/**
 * Mi Ruta tab view (RFC FR-D2, FR-D7, FR-D8): focusable heading plus the
 * route feature built in T-022 and the publish/refuel entries of T-220.
 * Light DOM so the router finds `[data-focus]` without crossing shadow
 * boundaries. The feature bundles (route store, publish wizard, refuel
 * form) are loaded on demand: the route swap should stay as fast as the
 * other tabs. The `h2` + `[data-focus]` contract is what the shell tests
 * and the router focus management rely on; keep it stable.
 */

const TAG = 'bp-ruta-view';

const ENTRY_STYLE = `
bp-ruta-view .bp-ruta-extras { margin-top: 16px; }
bp-ruta-view .bp-ruta-extras .entry {
  min-height: 44px; min-width: 44px; padding: 10px 16px; margin: 0 10px 10px 0;
  border: 1px solid var(--line); border-radius: var(--r-m);
  background: var(--surface); color: var(--text);
  font: inherit; font-weight: 650; font-size: 0.875rem;
}
bp-ruta-view .bp-ruta-extras .entry:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
bp-ruta-view .bp-ruta-extras .panel { margin-top: 10px; padding: 4px 0; }
`;

interface DriverContextLike {
  readonly trucks?: readonly { readonly id: string; readonly label: string }[];
  readonly clients?: readonly { readonly id: string; readonly name: string }[];
  readonly defaultTruckId?: string | null;
  readonly defaultClientId?: string | null;
}

interface PublishHomeLike extends HTMLElement {
  context: DriverContextLike;
}

interface RefuelHomeLike extends HTMLElement {
  context: DriverContextLike;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const stringField = (value: unknown, field: string): string | null =>
  isObject(value) && typeof value[field] === 'string' ? (value[field] as string) : null;

const toTrucks = (value: unknown): readonly { readonly id: string; readonly label: string }[] => {
  if (!isObject(value) || !Array.isArray(value['trucks'])) return [];
  return value['trucks'].flatMap((entry) => {
    const id = stringField(entry, 'id');
    const label = stringField(entry, 'label');
    return id !== null && label !== null ? [{ id, label }] : [];
  });
};

const toClients = (value: unknown): readonly { readonly id: string; readonly name: string }[] => {
  if (!isObject(value) || !Array.isArray(value['clients'])) return [];
  return value['clients'].flatMap((entry) => {
    const id = stringField(entry, 'id');
    const name = stringField(entry, 'name');
    return id !== null && name !== null ? [{ id, name }] : [];
  });
};

/** Driver context for publish/refuel flows (TDD §8: me + trucks). */
async function loadDriverContext(): Promise<DriverContextLike> {
  try {
    const [meResponse, trucksResponse] = await Promise.all([
      fetch('/api/v1/me', { headers: { accept: 'application/json' } }),
      fetch('/api/v1/trucks', { headers: { accept: 'application/json' } }),
    ]);
    if (!meResponse.ok || !trucksResponse.ok) return {};
    const me: unknown = await meResponse.json();
    const trucks: unknown = await trucksResponse.json();
    return {
      trucks: toTrucks(trucks),
      clients: toClients(me),
      defaultTruckId: stringField(me, 'defaultTruckId'),
      defaultClientId: stringField(me, 'defaultClientId'),
    };
  } catch {
    return {};
  }
}

export class BpRutaView extends HTMLElement {
  #driverContext: Promise<DriverContextLike> | null = null;

  #context(): Promise<DriverContextLike> {
    this.#driverContext ??= loadDriverContext();
    return this.#driverContext;
  }

  connectedCallback(): void {
    this.className = 'bp-view';
    this.textContent = '';
    const style = document.createElement('style');
    style.textContent = ENTRY_STYLE;

    const heading = document.createElement('h2');
    heading.dataset.focus = '';
    heading.tabIndex = -1;
    heading.textContent = 'Mi Ruta';

    const slot = document.createElement('div');
    slot.className = 'bp-route-slot';

    // T-220 entries: publicar/cerrar viaje (FR-D7) and repostajes (FR-D8).
    const extras = document.createElement('div');
    extras.className = 'bp-ruta-extras';
    const publishEntry = document.createElement('button');
    publishEntry.type = 'button';
    publishEntry.className = 'entry';
    publishEntry.dataset.entry = 'publish';
    publishEntry.textContent = 'Publicar viaje';
    publishEntry.setAttribute('aria-expanded', 'false');
    publishEntry.setAttribute('aria-controls', 'bp-ruta-publish-panel');
    const publishPanel = document.createElement('div');
    publishPanel.className = 'panel';
    publishPanel.id = 'bp-ruta-publish-panel';
    publishPanel.hidden = true;
    const refuelEntry = document.createElement('button');
    refuelEntry.type = 'button';
    refuelEntry.className = 'entry';
    refuelEntry.dataset.entry = 'refuel';
    refuelEntry.textContent = 'Repostajes';
    refuelEntry.setAttribute('aria-expanded', 'false');
    refuelEntry.setAttribute('aria-controls', 'bp-ruta-refuel-panel');
    const refuelPanel = document.createElement('div');
    refuelPanel.className = 'panel';
    refuelPanel.id = 'bp-ruta-refuel-panel';
    refuelPanel.hidden = true;
    extras.append(publishEntry, publishPanel, refuelEntry, refuelPanel);

    this.listenEntry(publishEntry, publishPanel, () => this.#mountPublish(publishPanel));
    this.listenEntry(refuelEntry, refuelPanel, () => this.#mountRefuel(refuelPanel));

    this.append(style, heading, slot, extras);
    void import('../../features/route/route-home.js').then(() => {
      slot.replaceChildren(document.createElement('bp-route-home'));
    });
  }

  /** Toggles a panel and lazily mounts its feature bundle once. */
  listenEntry(entry: HTMLButtonElement, panel: HTMLElement, mount: () => void): void {
    let mounted = false;
    entry.addEventListener('click', () => {
      const expanded = entry.getAttribute('aria-expanded') === 'true';
      entry.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      panel.hidden = expanded;
      if (!expanded && !mounted) {
        mount();
        mounted = true;
      }
    });
  }

  /** Publish/cerrar flow (FR-D7): loads the driver context from the API. */
  async #mountPublish(panel: HTMLElement): Promise<void> {
    await import('../../features/publish/bp-publish-home.js');
    if (panel.querySelector('bp-publish-home') !== null) return;
    const home = document.createElement('bp-publish-home') as PublishHomeLike;
    panel.replaceChildren(home);
    home.context = await this.#context();
  }

  async #mountRefuel(panel: HTMLElement): Promise<void> {
    await import('../../features/refuel/bp-refuel-home.js');
    if (panel.querySelector('bp-refuel-home') !== null) return;
    const home = document.createElement('bp-refuel-home') as RefuelHomeLike;
    panel.replaceChildren(home);
    home.context = await this.#context();
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpRutaView);
}

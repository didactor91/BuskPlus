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

interface PublishHomeLike extends HTMLElement {
  context: unknown;
}

interface RefuelHomeLike extends HTMLElement {
  context: unknown;
}

export class BpRutaView extends HTMLElement {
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

  /** Publish/cerrar flow (FR-D7): the driver context is empty for now —
   * `/api/v1/me` does not expose trucks/clients yet; hosts inject it via
   * the `context` property (see `bp-publish-home`). */
  async #mountPublish(panel: HTMLElement): Promise<void> {
    await import('../../features/publish/bp-publish-home.js');
    if (panel.querySelector('bp-publish-home') !== null) return;
    const home = document.createElement('bp-publish-home') as PublishHomeLike;
    home.context = {};
    panel.replaceChildren(home);
  }

  async #mountRefuel(panel: HTMLElement): Promise<void> {
    await import('../../features/refuel/bp-refuel-home.js');
    if (panel.querySelector('bp-refuel-home') !== null) return;
    const home = document.createElement('bp-refuel-home') as RefuelHomeLike;
    home.context = {};
    panel.replaceChildren(home);
  }
}

if (customElements.get(TAG) === undefined) {
  customElements.define(TAG, BpRutaView);
}

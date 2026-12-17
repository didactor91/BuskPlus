// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { STORES, type StaticStore } from './stores-data.js';
import './bp-store-card.js';
import type { BpStoreCard, BpStoreCardCopyDetail } from './bp-store-card.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function firstStore(): StaticStore {
  const store = STORES[0];
  if (!store) throw new Error('empty catalog fixture');
  return store;
}

function makeCard(store: StaticStore | null, isApplePlatform = false): BpStoreCard {
  const el = document.createElement('bp-store-card') as BpStoreCard;
  if (store) el.store = store;
  el.isApplePlatform = isApplePlatform;
  document.body.append(el);
  return el;
}

function shadow(card: BpStoreCard): ShadowRoot {
  const root = card.shadowRoot;
  if (!root) throw new Error('no shadow root');
  return root;
}

function query<T extends Element>(card: BpStoreCard, selector: string): T {
  const node = shadow(card).querySelector<T>(selector);
  if (!node) throw new Error(`missing ${selector}`);
  return node;
}

describe('bp-store-card', () => {
  it('renders id, name and address without the brand prefix', async () => {
    const card = makeCard(firstStore());
    await settled();
    expect(query(card, '.name').textContent).toBe('Plaça la Sal');
    expect(query(card, '.id').textContent).toBe('01');
    expect(query(card, '.city').textContent).toBe('Lleida');
    expect(query(card, '.addr').textContent).toBe('Plaça la Sal, 4');
  });

  it('exposes a real tel: link for the phone', async () => {
    const card = makeCard(firstStore());
    await settled();
    const call = query<HTMLAnchorElement>(card, 'a.call');
    expect(call.getAttribute('href')).toBe('tel:973241053');
    expect(call.getAttribute('aria-label')).toBe('Llamar al 973 24 10 53');
    expect(call.textContent).toContain('Llamar');
  });

  it('links the map to Google Maps by default with safe target', async () => {
    const card = makeCard(firstStore());
    await settled();
    const map = query<HTMLAnchorElement>(card, 'a.map');
    expect(map.getAttribute('href')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=' +
        encodeURIComponent('41.617016,0.628293'),
    );
    expect(map.getAttribute('target')).toBe('_blank');
    expect(map.getAttribute('rel')).toContain('noopener');
    expect(map.getAttribute('aria-label')).toContain('Cómo llegar a Plusfrésc: PLAÇA LA SAL');
  });

  it('links the map to Apple Maps on Apple platforms without a new tab', async () => {
    const card = makeCard(firstStore(), true);
    await settled();
    const map = query<HTMLAnchorElement>(card, 'a.map');
    expect(map.getAttribute('href')).toBe(
      'https://maps.apple.com/?dirflg=d&daddr=' + encodeURIComponent('41.617016,0.628293'),
    );
    expect(map.getAttribute('target')).toBeNull();
  });

  it('shows hours and the "Más datos" collapsible with Wi-Fi and coordinates', async () => {
    const card = makeCard(firstStore());
    await settled();
    expect(query(card, '.hours').textContent).toContain('9.00h a 14.30h -17.00 a 21.00h');
    const details = query(card, 'details.extra');
    const summary = query(card, 'details.extra summary');
    expect(summary.textContent).toBe('Más datos');
    expect(query(card, '.wifi').textContent).toBe('Wi-Fi');
    expect(query(card, '.coords').textContent).toBe('41.617016, 0.628293');
    expect(details.querySelector('summary')).not.toBeNull();
  });

  it('shows "Sin Wi-Fi" text for shops without Wi-Fi', async () => {
    const card = makeCard(STORES.find((s) => !s.hasWifi) ?? null);
    await settled();
    expect(query(card, '.wifi').textContent).toBe('Sin Wi-Fi');
  });

  it('emits copy with the coordinates when the coords button is pressed', async () => {
    const card = makeCard(firstStore());
    await settled();
    const events: BpStoreCardCopyDetail[] = [];
    card.addEventListener('copy', (event) => {
      events.push((event as unknown as CustomEvent<BpStoreCardCopyDetail>).detail);
    });
    query<HTMLButtonElement>(card, '.coords').click();
    expect(events).toEqual([{ lat: 41.617016, lng: 0.628293, text: '41.617016, 0.628293' }]);
  });

  it('renders nothing when no store is set', async () => {
    const card = makeCard(null);
    await settled();
    expect(shadow(card).querySelector('a.call')).toBeNull();
    expect(shadow(card).querySelector('a.map')).toBeNull();
  });

  it('keeps touch targets at 44 px in its styles', async () => {
    const card = makeCard(firstStore());
    await settled();
    const style = shadow(card).querySelector('style');
    expect(style?.textContent).toContain('min-height: 44px');
  });
});

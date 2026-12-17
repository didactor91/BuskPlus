// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import './route-home.js';
import { ROUTE_STORAGE_KEY } from './trips-adapter.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeHome(): HTMLElement {
  const el = document.createElement('bp-route-home');
  document.body.append(el);
  return el;
}

function editor(home: HTMLElement): Element {
  const el = home.querySelector('bp-trip-editor');
  if (!el) throw new Error('missing bp-trip-editor');
  return el;
}

function createButton(home: HTMLElement): HTMLButtonElement {
  const button = home.querySelector<HTMLButtonElement>('button[data-route="create"]');
  if (!button) throw new Error('missing create button');
  return button;
}

beforeEach(() => {
  localStorage.removeItem(ROUTE_STORAGE_KEY);
});

describe('bp-route-home', () => {
  it('starts with an empty invitation and no chips', async () => {
    const home = makeHome();
    await settled();
    expect(home.textContent).toContain('Crea un viaje');
    expect(home.querySelectorAll('button.chip')).toHaveLength(0);
  });

  it('creates a trip, shows the chip and mounts the editor', async () => {
    const home = makeHome();
    await settled();
    createButton(home).click();
    await settled();
    expect(home.querySelectorAll('button.chip')).toHaveLength(1);
    expect(home.querySelector('button.chip')?.textContent).toBe('Viaje 1');
    expect(home.querySelector('bp-trip-editor')).not.toBeNull();
    expect(home.textContent).not.toContain('Crea un viaje');
  });

  it('keeps edits in the store and persists them to localStorage', async () => {
    const home = makeHome();
    await settled();
    createButton(home).click();
    await settled();
    const editorEl = editor(home);
    const add = editorEl.querySelector<HTMLInputElement>('input[data-add="stores"]');
    const submit = editorEl.querySelector<HTMLButtonElement>('button[data-add="submit"]');
    if (!add || !submit) throw new Error('missing add form');
    add.value = '28 (V)';
    submit.click();
    await settled();
    const raw = localStorage.getItem(ROUTE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed =
      raw !== null ? (JSON.parse(raw) as { trips: { stops: { storeId: string }[] }[] }) : null;
    expect(parsed?.trips[0]?.stops[0]?.storeId).toBe('28');
  });

  it('switches the active trip when the switcher fires select', async () => {
    const home = makeHome();
    await settled();
    createButton(home).click();
    await settled();
    createButton(home).click();
    await settled();
    expect(home.querySelectorAll('button.chip')).toHaveLength(2);
    const chips = [...home.querySelectorAll<HTMLButtonElement>('button.chip')];
    chips[0]?.click();
    await settled();
    const pressed = [...home.querySelectorAll('button.chip')].map((chip) =>
      chip.getAttribute('aria-pressed'),
    );
    expect(pressed).toEqual(['true', 'false']);
  });
});

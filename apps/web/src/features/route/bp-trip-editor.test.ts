// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-trip-editor.js';
import type {
  BpTripEditor,
  BpTripEditorChangeDetail,
  BpTripEditorDoneDetail,
} from './bp-trip-editor.js';
import type { RouteTrip } from './route-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeEditor(trip: RouteTrip | null): BpTripEditor {
  const el = document.createElement('bp-trip-editor') as BpTripEditor;
  el.trip = trip;
  document.body.append(el);
  return el;
}

interface Recording {
  readonly changes: BpTripEditorChangeDetail[];
  readonly dones: BpTripEditorDoneDetail[];
}

function record(editor: BpTripEditor): Recording {
  const changes: BpTripEditorChangeDetail[] = [];
  const dones: BpTripEditorDoneDetail[] = [];
  editor.addEventListener('change', (event) => {
    changes.push((event as CustomEvent<BpTripEditorChangeDetail>).detail);
  });
  editor.addEventListener('done', (event) => {
    dones.push((event as CustomEvent<BpTripEditorDoneDetail>).detail);
  });
  return { changes, dones };
}

function kmStartInput(editor: BpTripEditor): HTMLInputElement {
  const field = editor.querySelector<HTMLInputElement>('input[data-km="start"]');
  if (!field) throw new Error('missing km start input');
  return field;
}

function kmEndInput(editor: BpTripEditor): HTMLInputElement {
  const field = editor.querySelector<HTMLInputElement>('input[data-km="end"]');
  if (!field) throw new Error('missing km end input');
  return field;
}

function addInput(editor: BpTripEditor): HTMLInputElement {
  const field = editor.querySelector<HTMLInputElement>('input[data-add="stores"]');
  if (!field) throw new Error('missing add stores input');
  return field;
}

function addButton(editor: BpTripEditor): HTMLButtonElement {
  const button = editor.querySelector<HTMLButtonElement>('button[data-add="submit"]');
  if (!button) throw new Error('missing add button');
  return button;
}

function stopRows(editor: BpTripEditor): HTMLElement[] {
  return [...editor.querySelectorAll<HTMLElement>('li.stop')];
}

function statusRegion(editor: BpTripEditor): HTMLElement {
  const region = editor.querySelector<HTMLElement>('[role="status"]');
  if (!region) throw new Error('missing status region');
  return region;
}

function doneButton(row: HTMLElement): HTMLButtonElement {
  const button = row.querySelector<HTMLButtonElement>('button[data-stop="done"]');
  if (!button) throw new Error('missing done button');
  return button;
}

const TRIP: RouteTrip = {
  id: 't1',
  label: 'Viaje 1',
  kind: 'ruta',
  kmStart: 1200,
  kmEnd: null,
  stops: [
    { storeId: '28', types: ['V'], carts: 0, done: false },
    { storeId: '19', types: ['S', 'V', 'C', 'P'], carts: 2, done: true },
  ],
};

describe('bp-trip-editor', () => {
  it('shows an empty state without a trip', async () => {
    const editor = makeEditor(null);
    await settled();
    expect(editor.textContent).toContain('Crea un viaje');
    expect(editor.querySelector('form')).toBeNull();
  });

  it('renders km fields, the add form and one row per stop', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    expect(kmStartInput(editor).value).toBe('1200');
    expect(editor.querySelector('label[for="bp-trip-km-start"]')).not.toBeNull();
    expect(editor.querySelector('label[for="bp-trip-km-end"]')).not.toBeNull();
    expect(addInput(editor).getAttribute('aria-label')).toContain('tiendas');
    expect(stopRows(editor)).toHaveLength(2);
    expect(stopRows(editor)[0]?.dataset.storeId).toBe('28');
    expect(stopRows(editor)[1]?.dataset.storeId).toBe('19');
  });

  it('shows the store name next to the catalog id', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const row = stopRows(editor)[0];
    if (!row) throw new Error('missing first stop row');
    expect(row.textContent).toContain('28');
    expect(row.textContent).toContain('BORGES BLANQUES');
  });

  it('emits change when a stop type is toggled in the row picker', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const row = stopRows(editor)[0];
    if (!row) throw new Error('missing first stop row');
    const option = row.querySelector<HTMLButtonElement>('bp-type-picker button.type');
    option?.click();
    await settled();
    expect(changes[0]?.trip.stops[0]?.types).toEqual(['S', 'V']);
    expect(changes[0]?.trip.stops[1]?.types).toEqual(['S', 'V', 'C', 'P']);
  });

  it('emits change when the stop cart stepper changes', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const row = stopRows(editor)[0];
    const inc = row?.querySelector<HTMLButtonElement>('bp-cart-stepper button.inc');
    inc?.click();
    await settled();
    expect(changes[0]?.trip.stops[0]?.carts).toBe(1);
  });

  it('toggles hecha with aria-pressed and emits change plus done', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes, dones } = record(editor);
    const row = stopRows(editor)[0];
    const done = doneButton(row as HTMLElement);
    expect(done.getAttribute('aria-pressed')).toBe('false');
    expect(done.textContent).toContain('Marcar hecha');
    done.click();
    await settled();
    expect(changes[0]?.trip.stops[0]?.done).toBe(true);
    expect(dones[0]).toEqual({ index: 0, done: true });
    expect(doneButton(stopRows(editor)[0] as HTMLElement).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(doneButton(stopRows(editor)[0] as HTMLElement).textContent).toContain('Hecha');
  });

  it('removes a stop with its remove button', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const row = stopRows(editor)[0];
    const remove = row?.querySelector<HTMLButtonElement>('button[data-stop="remove"]');
    remove?.click();
    await settled();
    expect(changes[0]?.trip.stops.map((stop) => stop.storeId)).toEqual(['19']);
  });

  it('adds stops from a trip description with expanded types', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    addInput(editor).value = 'B5 (T)';
    addButton(editor).click();
    await settled();
    const added = changes[0]?.trip;
    expect(added?.stops.map((stop) => stop.storeId)).toEqual(['28', '19', 'B5']);
    expect(added?.stops[2]?.types).toEqual(['S', 'V', 'C', 'P']);
    expect(added?.stops[2]?.carts).toBe(0);
    expect(added?.stops[2]?.done).toBe(false);
  });

  it('merges a repeated store instead of duplicating the row', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    addInput(editor).value = '28 (C)';
    addButton(editor).click();
    await settled();
    const added = changes[0]?.trip;
    expect(added?.stops.map((stop) => stop.storeId)).toEqual(['28', '19']);
    expect(added?.stops[0]?.types).toEqual(['V', 'C']);
  });

  it('reports ignored tokens in a live status region', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    addInput(editor).value = '99 MANDO';
    addButton(editor).click();
    await settled();
    const region = statusRegion(editor);
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toContain('99');
    expect(region.textContent).toContain('MANDO');
    expect(changes).toEqual([]);
  });

  it('validates km: a final below the initial shows an error and no change', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const end = kmEndInput(editor);
    end.value = '1100';
    end.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expect(changes).toEqual([]);
    expect(editor.textContent).toContain('menor que el km inicial');
    end.value = '1500';
    end.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expect(changes[0]?.trip.kmEnd).toBe(1500);
  });

  it('emits change with a valid km inicial', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const start = kmStartInput(editor);
    start.value = '1300';
    start.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expect(changes[0]?.trip.kmStart).toBe(1300);
  });

  it('rejects negative km without emitting change', async () => {
    const editor = makeEditor(TRIP);
    await settled();
    const { changes } = record(editor);
    const start = kmStartInput(editor);
    start.value = '-5';
    start.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expect(changes).toEqual([]);
  });
});

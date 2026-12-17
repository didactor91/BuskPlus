// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-publish-home.js';
import type { BpPublishHome, OpenTripInfo } from './bp-publish-home.js';
import type { Outbox, OutboxRecord } from '../../sync/outbox.js';
import { createOutbox } from '../../sync/outbox.js';
import { isUuidV7 } from '../../sync/uuid7.js';
import type { DriverContext } from './publish-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const NOW = new Date(2026, 11, 16, 9, 0).getTime();

const CONTEXT_ONE: DriverContext = {
  trucks: [
    { id: 't-2', label: '2222 BCD' },
    { id: 't-1', label: '1111 ABC' },
  ],
  clients: [{ id: 'c-1', name: 'PlusFresc' }],
  defaultTruckId: 't-1',
};

const CONTEXT_MULTI: DriverContext = {
  ...CONTEXT_ONE,
  clients: [
    { id: 'c-1', name: 'PlusFresc' },
    { id: 'c-2', name: 'Otro cliente' },
  ],
};

const STORES = [
  { value: 'st-1', label: 'Plusfrésc: SORT' },
  { value: 'st-2', label: 'Plusfrésc: AGRAMUNT' },
];

function memoryOutbox(): { outbox: Outbox; records: OutboxRecord[] } {
  const records: OutboxRecord[] = [];
  const outbox = createOutbox({
    persistence: {
      load: async () => [...records],
      save: async (next) => {
        records.splice(0, records.length, ...next);
      },
    },
  });
  return { outbox, records };
}

interface HomeHarness {
  home: BpPublishHome;
  records: OutboxRecord[];
  flushCalls: Array<{ force?: boolean }>;
  flushResult: unknown;
}

function makeHome(
  context: DriverContext,
  flushResult: unknown = {
    kind: 'flushed',
    applied: 1,
    duplicate: 0,
    conflicts: [],
    rejected: [],
    deferred: [],
  },
): HomeHarness {
  const { outbox, records } = memoryOutbox();
  const flushCalls: Array<{ force?: boolean }> = [];
  const home = document.createElement('bp-publish-home') as BpPublishHome;
  home.context = context;
  home.deps = {
    outbox,
    now: () => NOW,
    loadStores: async () => STORES,
    sync: {
      flush: async (options?: { force?: boolean }) => {
        flushCalls.push(options ?? {});
        return flushResult as never;
      },
    },
  };
  document.body.append(home);
  return { home, records, flushCalls, flushResult };
}

const home = (h: HomeHarness): BpPublishHome => h.home;

const openEntry = (h: HomeHarness): HTMLButtonElement => {
  const button = h.home.querySelector<HTMLButtonElement>('.open-entry');
  if (!button) throw new Error('missing publish entry');
  return button;
};

const closeEntry = (h: HomeHarness): HTMLButtonElement => {
  const button = h.home.querySelector<HTMLButtonElement>('.close-entry');
  if (!button) throw new Error('missing close entry');
  return button;
};

const wizard = (h: HomeHarness): HTMLElement => {
  const el = h.home.querySelector<HTMLElement>('bp-wizard');
  if (!el) throw new Error('missing wizard');
  return el;
};

const nextButton = (h: HomeHarness): HTMLButtonElement => {
  const button = wizard(h).querySelector<HTMLButtonElement>('button.wizard-next');
  if (!button) throw new Error('missing wizard next button');
  return button;
};

const selectsIn = (h: HomeHarness): HTMLElement[] => [
  ...wizard(h).querySelectorAll<HTMLElement>('bp-select-search'),
];

const select = (el: HTMLElement, value: string): void => {
  (el as unknown as { select: (value: string) => void }).select(value);
};

const fieldOf = (h: HomeHarness, className: string): HTMLInputElement => {
  const field = wizard(h).querySelector<HTMLInputElement>(`input.${className}`);
  if (!field) throw new Error(`missing input .${className}`);
  return field;
};

const errorsOf = (h: HomeHarness): string[] =>
  [...h.home.querySelectorAll<HTMLElement>('.field-error')]
    .filter((el) => el.textContent !== '')
    .map((el) => el.getAttribute('data-error-for') ?? '');

const addStop = (h: HomeHarness, storeValue: string, type: string): void => {
  const storeSelect = selectsIn(h).at(-1);
  if (!storeSelect) throw new Error('missing store select');
  select(storeSelect, storeValue);
  const typeButton = wizard(h).querySelector<HTMLButtonElement>(`button[data-value="${type}"]`);
  if (!typeButton) throw new Error('missing type button');
  typeButton.click();
  const add = h.home.querySelector<HTMLButtonElement>('.add-stop');
  if (!add) throw new Error('missing add-stop button');
  add.click();
};

describe('bp-publish-home · publicar viaje', () => {
  it('opens the wizard with today date and the driver default truck first', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    openEntry(h).click();
    await settled();
    expect(wizard(h).hidden).toBe(false);
    expect(fieldOf(h, 'pub-date').value).toBe('2026-12-16');
    const truckSelect = selectsIn(h)[0];
    if (!truckSelect) throw new Error('missing truck select');
    // Open the listbox to see the rendered options.
    truckSelect.querySelector('input')?.dispatchEvent(new Event('focus'));
    await settled();
    const options = truckSelect.querySelectorAll<HTMLElement>('[role="option"]');
    expect(options).toHaveLength(2);
    expect((truckSelect as unknown as { value: string }).value).toBe('t-1');
    // The default truck is the FIRST option of the searchable select.
    const labels = [...truckSelect.querySelectorAll('[role="option"]')];
    expect(labels[0]?.textContent).toBe('1111 ABC');
  });

  it('blocks next and reports field errors without enqueueing', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '';
    const truckSelect = selectsIn(h)[0] as unknown as { clear: () => void } | undefined;
    truckSelect?.clear();
    nextButton(h).click();
    await settled();
    expect(errorsOf(h)).toEqual(expect.arrayContaining(['truckId', 'kmStart']));
    expect(h.records).toHaveLength(0);
  });

  it('step 2 shows no client selector for a single client', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    expect(selectsIn(h)).toHaveLength(1); // only the store select
  });

  it('step 2 shows the client selector only for more than one client', async () => {
    const h = makeHome(CONTEXT_MULTI);
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    const selects = selectsIn(h);
    expect(selects).toHaveLength(2);
    const clientSelect = selects[0] as unknown as { value: string };
    select(selects[0] as HTMLElement, 'c-2');
    expect(clientSelect.value).toBe('c-2');
  });

  it('requires a client choice when the selector is shown', async () => {
    const h = makeHome(CONTEXT_MULTI);
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    addStop(h, 'st-1', 'S');
    nextButton(h).click(); // on the last step this is Finalizar
    await settled();
    expect(errorsOf(h)).toContain('clientId');
    expect(h.records).toHaveLength(0);
  });

  it('finishing step 2 opens and sends the trip through the outbox', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    const opened: Array<{ tripId: string; kmStart: number }> = [];
    h.home.addEventListener('trip-opened', (event) => {
      opened.push((event as CustomEvent<{ tripId: string; kmStart: number }>).detail);
    });
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    addStop(h, 'st-1', 'S');
    nextButton(h).click(); // Finalizar
    await settled();
    await settled();

    expect(h.records).toHaveLength(1);
    const record = h.records[0];
    expect(record?.type).toBe('trip.create');
    expect(record && isUuidV7(record.tripId)).toBe(true);
    expect(record && isUuidV7(record.id)).toBe(true);
    expect(record?.payload).toMatchObject({
      truckId: 't-1',
      tripDate: '2026-12-16',
      kmStart: 120000,
    });
    expect(h.flushCalls).toEqual([{ force: true }]);
    expect(h.home.querySelector('.pub-status')?.textContent).toContain('enviado');
    const open: OpenTripInfo | null = home(h).openTrip;
    expect(open?.kmStart).toBe(120000);
    expect(open && isUuidV7(open.id)).toBe(true);
    expect(closeEntry(h).hidden).toBe(false);
    expect(opened[0]?.kmStart).toBe(120000);
    expect(opened[0] && isUuidV7(opened[0].tripId)).toBe(true);
  });

  it('blocks finish without any stop and explains why', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    nextButton(h).click();
    await settled();
    expect(errorsOf(h)).toContain('stops');
    expect(h.records).toHaveLength(0);
    expect(home(h).openTrip).toBeNull();
  });

  it('keeps the trip queued when the device is offline', async () => {
    const h = makeHome(CONTEXT_ONE, { kind: 'offline', retryDelayMs: 1000 });
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    addStop(h, 'st-2', 'V');
    nextButton(h).click();
    await settled();
    await settled();
    expect(h.records).toHaveLength(1);
    expect(h.home.querySelector('.pub-status')?.textContent).toContain('cola');
    expect(home(h).openTrip).not.toBeNull();
  });
});

describe('bp-publish-home · cerrar viaje', () => {
  const openTripFirst = async (h: HomeHarness): Promise<void> => {
    await settled();
    openEntry(h).click();
    await settled();
    fieldOf(h, 'pub-km').value = '120000';
    nextButton(h).click();
    await settled();
    addStop(h, 'st-1', 'S');
    nextButton(h).click();
    await settled();
    await settled();
  };

  it('asks for the final km and rejects one below the initial km', async () => {
    const h = makeHome(CONTEXT_ONE);
    await openTripFirst(h);
    closeEntry(h).click();
    await settled();
    const kmEnd = h.home.querySelector<HTMLInputElement>('input.close-km');
    expect(kmEnd).not.toBeNull();
    kmEnd!.value = '119999';
    h.home.querySelector<HTMLButtonElement>('.close-confirm')?.click();
    await settled();
    expect(errorsOf(h)).toContain('kmEnd');
    expect(h.records.filter((record) => record.type === 'trip.close')).toHaveLength(0);
    expect(home(h).openTrip).not.toBeNull();
  });

  it('closes the trip and then asks whether to open another or finish', async () => {
    const h = makeHome(CONTEXT_ONE);
    await settled();
    const closed: Array<{ tripId: string; kmEnd: number }> = [];
    h.home.addEventListener('trip-closed', (event) => {
      closed.push((event as CustomEvent<{ tripId: string; kmEnd: number }>).detail);
    });
    await openTripFirst(h);
    closeEntry(h).click();
    await settled();
    const kmEnd = h.home.querySelector<HTMLInputElement>('input.close-km');
    kmEnd!.value = '120450';
    h.home.querySelector<HTMLButtonElement>('.close-confirm')?.click();
    await settled();
    await settled();

    const closeRecord = h.records.find((record) => record.type === 'trip.close');
    expect(closeRecord?.payload).toEqual({ kmEnd: 120450 });
    expect(closeRecord && isUuidV7(closeRecord.tripId)).toBe(true);
    expect(home(h).openTrip).toBeNull();
    expect(h.flushCalls.length).toBeGreaterThanOrEqual(2);
    expect(h.home.querySelector('.pub-status')?.textContent).toContain('cerrado');
    expect(closed[0]?.kmEnd).toBe(120450);

    const question = h.home.querySelector<HTMLElement>('.after-close');
    expect(question?.hidden).toBe(false);
    const openAnother = h.home.querySelector<HTMLButtonElement>('.after-open');
    const finish = h.home.querySelector<HTMLButtonElement>('.after-finish');
    expect(openAnother?.textContent).toContain('Abrir otro viaje');
    expect(finish?.textContent).toContain('Finalizar');
  });

  it('«Abrir otro viaje» restarts the wizard prefilled with the final km', async () => {
    const h = makeHome(CONTEXT_ONE);
    await openTripFirst(h);
    closeEntry(h).click();
    await settled();
    h.home.querySelector<HTMLInputElement>('input.close-km')!.value = '120450';
    h.home.querySelector<HTMLButtonElement>('.close-confirm')?.click();
    await settled();
    await settled();
    h.home.querySelector<HTMLButtonElement>('.after-open')?.click();
    await settled();
    expect(wizard(h).hidden).toBe(false);
    expect(fieldOf(h, 'pub-km').value).toBe('120450');
    expect(fieldOf(h, 'pub-date').value).toBe('2026-12-16');
  });

  it('«Finalizar» closes the whole flow back to its initial entries', async () => {
    const h = makeHome(CONTEXT_ONE);
    await openTripFirst(h);
    closeEntry(h).click();
    await settled();
    h.home.querySelector<HTMLInputElement>('input.close-km')!.value = '120450';
    h.home.querySelector<HTMLButtonElement>('.close-confirm')?.click();
    await settled();
    await settled();
    h.home.querySelector<HTMLButtonElement>('.after-finish')?.click();
    await settled();
    expect(wizard(h).hidden).toBe(true);
    expect(h.home.querySelector('.after-close')?.getAttribute('hidden')).not.toBeNull();
    expect(closeEntry(h).hidden).toBe(true);
  });
});

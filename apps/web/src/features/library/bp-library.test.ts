// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-library.js';
import type {
  BpLibrary,
  BpLibraryDeleteDetail,
  BpLibraryExportDetail,
  BpLibraryImportDetail,
  BpLibrarySaveDetail,
} from './bp-library.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const items = () =>
  [
    { id: 'l1', kind: 'route', name: 'Mi Ruta', at: 1_700_000_000_000 },
    { id: 'l2', kind: 'plan', name: 'Plan semanal', at: 1_700_000_100_000 },
  ] as const;

async function makeLibrary(message = ''): Promise<BpLibrary> {
  const el = document.createElement('bp-library') as BpLibrary;
  el.items = items();
  el.message = message;
  document.body.append(el);
  await settled();
  return el;
}

interface Recording {
  saves: BpLibrarySaveDetail[];
  exports: BpLibraryExportDetail[];
  imports: BpLibraryImportDetail[];
  deletes: BpLibraryDeleteDetail[];
}

function record(el: BpLibrary): Recording {
  const recording: Recording = { saves: [], exports: [], imports: [], deletes: [] };
  el.addEventListener('save', (e) =>
    recording.saves.push((e as CustomEvent<BpLibrarySaveDetail>).detail),
  );
  el.addEventListener('export', (e) =>
    recording.exports.push((e as CustomEvent<BpLibraryExportDetail>).detail),
  );
  el.addEventListener('import', (e) =>
    recording.imports.push((e as CustomEvent<BpLibraryImportDetail>).detail),
  );
  el.addEventListener('delete', (e) =>
    recording.deletes.push((e as CustomEvent<BpLibraryDeleteDetail>).detail),
  );
  return recording;
}

const textOf = (el: BpLibrary): string[] =>
  [...el.querySelectorAll('[data-lib-item]')].map((li) => li.textContent ?? '');

describe('bp-library', () => {
  it('renders the saved items with name, kind and date', async () => {
    const el = await makeLibrary();
    expect(textOf(el)[0]).toContain('Mi Ruta');
    expect(textOf(el)[0]).toContain('Ruta');
    expect(textOf(el)[1]).toContain('Plan semanal');
    expect(textOf(el)[1]).toContain('Plan');
    expect(textOf(el)[1]).toContain('2023');
  });

  it('emits save with the route kind', async () => {
    const el = await makeLibrary();
    const r = record(el);
    el.querySelector<HTMLButtonElement>('[data-act="save-route"]')?.click();
    expect(r.saves).toEqual([{ kind: 'route' }]);
  });

  it('emits save with the plan kind', async () => {
    const el = await makeLibrary();
    const r = record(el);
    el.querySelector<HTMLButtonElement>('[data-act="save-plan"]')?.click();
    expect(r.saves).toEqual([{ kind: 'plan' }]);
  });

  it('emits export for the whole backup with the chosen passphrase', async () => {
    const el = await makeLibrary();
    const r = record(el);
    const pass = el.querySelector<HTMLInputElement>('input[data-role="export-pass"]');
    if (pass === null) throw new Error('missing export passphrase input');
    pass.value = 'secreta';
    el.querySelector<HTMLButtonElement>('[data-act="export-backup"]')?.click();
    expect(r.exports).toEqual([{ itemId: null, passphrase: 'secreta' }]);
  });

  it('emits export for a single item', async () => {
    const el = await makeLibrary();
    const r = record(el);
    el.querySelector<HTMLButtonElement>('[data-act="export-item"][data-id="l2"]')?.click();
    expect(r.exports).toEqual([{ itemId: 'l2', passphrase: '' }]);
  });

  it('emits delete with the item id', async () => {
    const el = await makeLibrary();
    const r = record(el);
    el.querySelector<HTMLButtonElement>('[data-act="delete-item"][data-id="l1"]')?.click();
    expect(r.deletes).toEqual([{ itemId: 'l1' }]);
  });

  it('emits import only when a file has been chosen, carrying text and passphrase', async () => {
    const el = await makeLibrary();
    const r = record(el);
    const input = el.querySelector<HTMLInputElement>('input[data-role="import-file"]');
    if (input === null) throw new Error('missing import file input');
    el.querySelector<HTMLButtonElement>('[data-act="import"]')?.click();
    expect(r.imports).toEqual([]);
    const file = new File(['{"app":"buskplu","v":1,"kind":"backup"}'], 'copia.json', {
      type: 'application/json',
    });
    Object.defineProperty(input, 'files', { value: [file] });
    const pass = el.querySelector<HTMLInputElement>('input[data-role="import-pass"]');
    if (pass === null) throw new Error('missing import passphrase input');
    pass.value = 'clave';
    el.querySelector<HTMLButtonElement>('[data-act="import"]')?.click();
    await settled();
    expect(r.imports).toEqual([
      { text: '{"app":"buskplu","v":1,"kind":"backup"}', passphrase: 'clave' },
    ]);
  });

  it('shows the shared status message with role=status', async () => {
    const el = await makeLibrary('Copia restaurada: 2 viajes.');
    const status = el.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Copia restaurada: 2 viajes.');
  });

  it('keeps labels on every input for accessible forms', async () => {
    const el = await makeLibrary();
    for (const input of el.querySelectorAll('input')) {
      const label = input.labels?.[0];
      expect(label, `input ${input.dataset.role ?? ''} must have a label`).toBeTruthy();
      expect(label?.textContent?.trim() ?? '').not.toBe('');
    }
  });
});

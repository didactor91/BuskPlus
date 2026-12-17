// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import './bp-refuel-home.js';
import type { BpRefuelHome } from './bp-refuel-home.js';
import type { RefuelInput } from './refuel-model.js';
import { ApiError, ApiNetworkError } from '../../api/errors.js';
import type { DriverContext } from '../publish/publish-model.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const CONTEXT: DriverContext = {
  trucks: [
    { id: 't-2', label: '2222 BCD' },
    { id: 't-1', label: '1111 ABC' },
  ],
  defaultTruckId: 't-1',
};

function makeHome(): { home: BpRefuelHome; createRefuel: ReturnType<typeof vi.fn> } {
  const createRefuel = vi.fn();
  const home = document.createElement('bp-refuel-home') as BpRefuelHome;
  home.context = CONTEXT;
  home.api = { createRefuel };
  document.body.append(home);
  return { home, createRefuel };
}

const field = (home: BpRefuelHome, className: string): HTMLInputElement => {
  const el = home.querySelector<HTMLInputElement>(`input.${className}`);
  if (!el) throw new Error(`missing input .${className}`);
  return el;
};

const truckSelect = (home: BpRefuelHome): { select: (value: string) => void; value: string } => {
  const el = home.querySelector('bp-select-search');
  if (!el) throw new Error('missing truck select');
  return el as unknown as { select: (value: string) => void; value: string };
};

const submit = (home: BpRefuelHome): HTMLButtonElement => {
  const button = home.querySelector<HTMLButtonElement>('.refuel-submit');
  if (!button) throw new Error('missing submit button');
  return button;
};

const errorText = (home: BpRefuelHome): string =>
  [...home.querySelectorAll<HTMLElement>('.field-error')]
    .map((el) => el.textContent ?? '')
    .filter((text) => text.length > 0)
    .join(' | ');

describe('bp-refuel-home · repostajes', () => {
  it('renders the form with today date and the default truck preselected', async () => {
    const { home } = makeHome();
    await settled();
    expect(field(home, 'refuel-date').value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(truckSelect(home).value).toBe('t-1');
    // Open the listbox to see the rendered options (default truck first).
    home.querySelector('bp-select-search input')?.dispatchEvent(new Event('focus'));
    await settled();
    const options = home.querySelectorAll<HTMLElement>('bp-select-search [role="option"]');
    expect(options[0]?.textContent).toBe('1111 ABC');
  });

  it('rejects an empty submit with typed field errors and no request', async () => {
    const { home, createRefuel } = makeHome();
    await settled();
    submit(home).click();
    await settled();
    const errors = errorText(home);
    expect(errors).toContain('km');
    expect(errors).toContain('litros');
    expect(createRefuel).not.toHaveBeenCalled();
  });

  it('rejects liters = 0 and negative km without calling the api', async () => {
    const { home, createRefuel } = makeHome();
    await settled();
    field(home, 'refuel-km').value = '-5';
    field(home, 'refuel-liters').value = '0';
    submit(home).click();
    await settled();
    expect(createRefuel).not.toHaveBeenCalled();
    expect(errorText(home)).toContain('mayores que 0');
  });

  it('submits a valid refuel with a client UUIDv7 id', async () => {
    const { home, createRefuel } = makeHome();
    createRefuel.mockResolvedValue({
      id: 'r-1',
      driverId: 'd-1',
      truckId: 't-1',
      refuelDate: '2026-12-16',
      km: 120000,
      liters: 40,
    });
    await settled();
    field(home, 'refuel-km').value = '120000';
    field(home, 'refuel-liters').value = '40';
    truckSelect(home).select('t-2');
    submit(home).click();
    await settled();
    await settled();
    expect(createRefuel).toHaveBeenCalledTimes(1);
    const input = createRefuel.mock.calls[0]?.[0] as RefuelInput;
    expect(input.truckId).toBe('t-2');
    expect(input.km).toBe(120000);
    expect(input.liters).toBe(40);
    expect(input.refuelDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(input.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(home.querySelector('.refuel-status')?.textContent).toContain('guardado');
  });

  it('shows a typed ApiError (code + detail) from the api', async () => {
    const { home, createRefuel } = makeHome();
    createRefuel.mockRejectedValue(
      new ApiError({
        code: 'TRUCK_NOT_FOUND',
        status: 400,
        message: 'Bad Request',
        problem: {
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          code: 'TRUCK_NOT_FOUND',
          detail: 'El camión no existe',
        },
      }),
    );
    await settled();
    field(home, 'refuel-km').value = '120000';
    field(home, 'refuel-liters').value = '40';
    submit(home).click();
    await settled();
    await settled();
    expect(createRefuel).toHaveBeenCalledTimes(1);
    expect(home.querySelector('.refuel-error')?.textContent).toContain('TRUCK_NOT_FOUND');
    expect(home.querySelector('.refuel-error')?.textContent).toContain('El camión no existe');
    expect(home.querySelector('.refuel-error')?.getAttribute('role')).toBe('alert');
  });

  it('shows a network failure as an offline message, not a crash', async () => {
    const { home, createRefuel } = makeHome();
    createRefuel.mockRejectedValue(new ApiNetworkError(new TypeError('offline')));
    await settled();
    field(home, 'refuel-km').value = '120000';
    field(home, 'refuel-liters').value = '40';
    submit(home).click();
    await settled();
    await settled();
    expect(home.querySelector('.refuel-error')?.textContent).toContain('conexión');
  });
});

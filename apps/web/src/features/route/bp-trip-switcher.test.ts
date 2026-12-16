// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-trip-switcher.js';
import type { BpTripSwitcher, BpTripSwitcherSelectDetail } from './bp-trip-switcher.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface ChipFixture {
  readonly id: string;
  readonly label: string;
}

function makeSwitcher(trips: readonly ChipFixture[], active?: string): BpTripSwitcher {
  const el = document.createElement('bp-trip-switcher') as BpTripSwitcher;
  el.setAttribute('trips', JSON.stringify(trips));
  if (active !== undefined) el.setAttribute('active', active);
  document.body.append(el);
  return el;
}

function chips(switcher: BpTripSwitcher): HTMLButtonElement[] {
  return [...switcher.querySelectorAll<HTMLButtonElement>('button.chip')];
}

function styleText(el: Element): string {
  const style = el.querySelector('style');
  if (!style) throw new Error('missing style');
  return style.textContent ?? '';
}

describe('bp-trip-switcher', () => {
  it('renders a labelled group with one chip per trip', () => {
    const switcher = makeSwitcher([
      { id: 't1', label: 'Viaje 1' },
      { id: 't2', label: 'Viaje 2' },
    ]);
    const group = switcher.querySelector('[role="group"]');
    expect(group).not.toBeNull();
    expect(group?.getAttribute('aria-label')).toBe('Viajes');
    expect(chips(switcher).map((chip) => chip.textContent)).toEqual(['Viaje 1', 'Viaje 2']);
  });

  it('marks the active chip with aria-pressed, never color only', async () => {
    const switcher = makeSwitcher(
      [
        { id: 't1', label: 'Viaje 1' },
        { id: 't2', label: 'Viaje 2' },
      ],
      't2',
    );
    await settled();
    const pressed = chips(switcher).map((chip) => chip.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'true']);
  });

  it('emits select with the chip id when clicked', () => {
    const switcher = makeSwitcher(
      [
        { id: 't1', label: 'Viaje 1' },
        { id: 't2', label: 'Viaje 2' },
      ],
      't1',
    );
    const events: BpTripSwitcherSelectDetail[] = [];
    switcher.addEventListener('select', (event) => {
      events.push((event as CustomEvent<BpTripSwitcherSelectDetail>).detail);
    });
    chips(switcher)[1]?.click();
    expect(events).toEqual([{ id: 't2', index: 1 }]);
  });

  it('keeps chips pressed in sync when the active attribute changes', async () => {
    const switcher = makeSwitcher([{ id: 't1', label: 'Viaje 1' }], 't1');
    switcher.setAttribute('active', 't1');
    await settled();
    expect(chips(switcher)[0]?.getAttribute('aria-pressed')).toBe('true');
    switcher.removeAttribute('active');
    await settled();
    expect(chips(switcher)[0]?.getAttribute('aria-pressed')).toBe('false');
  });

  it('renders an empty group without trips', () => {
    const switcher = makeSwitcher([]);
    expect(switcher.querySelector('[role="group"]')).not.toBeNull();
    expect(chips(switcher)).toHaveLength(0);
  });

  it('keeps every chip on a 44px touch target', () => {
    const switcher = makeSwitcher([{ id: 't1', label: 'Viaje 1' }]);
    expect(styleText(switcher)).toContain('min-height: 44px');
    expect(styleText(switcher)).toContain('min-width: 44px');
  });

  it('ignores malformed trips JSON instead of throwing', () => {
    const el = document.createElement('bp-trip-switcher') as BpTripSwitcher;
    el.setAttribute('trips', '{not-json');
    document.body.append(el);
    expect(chips(el)).toHaveLength(0);
  });
});

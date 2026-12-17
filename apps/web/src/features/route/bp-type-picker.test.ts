// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-type-picker.js';
import type { BpTypePicker, BpTypePickerChangeDetail } from './bp-type-picker.js';
import type { LoadType } from '@buskplu/schema';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const ALL_TYPES: readonly LoadType[] = ['S', 'V', 'C', 'P', 'RC'];

function makePicker(value?: string): BpTypePicker {
  const el = document.createElement('bp-type-picker') as BpTypePicker;
  if (value !== undefined) el.setAttribute('value', value);
  document.body.append(el);
  return el;
}

function options(picker: BpTypePicker): HTMLButtonElement[] {
  return [...picker.querySelectorAll<HTMLButtonElement>('button.type')];
}

function styleText(el: Element): string {
  const style = el.querySelector('style');
  if (!style) throw new Error('missing style');
  return style.textContent ?? '';
}

function changes(picker: BpTypePicker): BpTypePickerChangeDetail[] {
  const collected: BpTypePickerChangeDetail[] = [];
  picker.addEventListener('change', (event) => {
    collected.push((event as CustomEvent<BpTypePickerChangeDetail>).detail);
  });
  return collected;
}

describe('bp-type-picker', () => {
  it('renders the five base types with accessible full-name labels', () => {
    const picker = makePicker();
    const buttons = options(picker);
    expect(buttons.map((button) => button.textContent)).toEqual(ALL_TYPES.map((t) => t));
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Secos (S)',
      'Verdura (V)',
      'Congelados (C)',
      'Pan (P)',
      'Recogida (RC)',
    ]);
  });

  it('marks the types of the value attribute with aria-pressed', async () => {
    const picker = makePicker('["S","RC"]');
    await settled();
    expect(options(picker).map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'true',
    ]);
  });

  it('accepts a comma-separated value attribute too', async () => {
    const picker = makePicker('V,C');
    await settled();
    expect(options(picker).map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'true',
      'false',
      'false',
    ]);
  });

  it('emits change with the new value when a type is toggled on and off', () => {
    const picker = makePicker('S');
    const collected = changes(picker);
    const second = options(picker)[1];
    if (!second) throw new Error('missing V button');
    second.click();
    expect(collected[0]?.value).toEqual(['S', 'V']);
    second.click();
    expect(collected[1]?.value).toEqual(['S']);
  });

  it('keeps base types deduplicated and in picker order', async () => {
    const picker = makePicker('RC,S');
    await settled();
    const collected = changes(picker);
    const third = options(picker)[2];
    if (!third) throw new Error('missing C button');
    third.click();
    expect(collected[0]?.value).toEqual(['S', 'C', 'RC']);
  });

  it('never relies on color alone: pressed state is an attribute', async () => {
    const picker = makePicker('P');
    await settled();
    const pressed = options(picker).filter(
      (button) => button.getAttribute('aria-pressed') === 'true',
    );
    expect(pressed.map((button) => button.textContent)).toEqual(['P']);
  });

  it('keeps every type option on a 44px touch target', () => {
    const picker = makePicker();
    expect(styleText(picker)).toContain('min-height: 44px');
    expect(styleText(picker)).toContain('min-width: 44px');
  });
});

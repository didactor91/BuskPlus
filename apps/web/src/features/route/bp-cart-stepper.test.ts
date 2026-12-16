// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-cart-stepper.js';
import type { BpCartStepper, BpCartStepperChangeDetail } from './bp-cart-stepper.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeStepper(attrs: Record<string, string> = {}): BpCartStepper {
  const el = document.createElement('bp-cart-stepper') as BpCartStepper;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  document.body.append(el);
  return el;
}

function decButton(stepper: BpCartStepper): HTMLButtonElement {
  const button = stepper.querySelector<HTMLButtonElement>('button.dec');
  if (!button) throw new Error('missing − button');
  return button;
}

function incButton(stepper: BpCartStepper): HTMLButtonElement {
  const button = stepper.querySelector<HTMLButtonElement>('button.inc');
  if (!button) throw new Error('missing + button');
  return button;
}

function input(stepper: BpCartStepper): HTMLInputElement {
  const field = stepper.querySelector<HTMLInputElement>('input');
  if (!field) throw new Error('missing carros input');
  return field;
}

function collectChanges(stepper: BpCartStepper): { events: BpCartStepperChangeDetail[] } {
  const events: BpCartStepperChangeDetail[] = [];
  stepper.addEventListener('change', (event) => {
    events.push((event as CustomEvent<BpCartStepperChangeDetail>).detail);
  });
  return { events };
}

function styleText(el: Element): string {
  const style = el.querySelector('style');
  if (!style) throw new Error('missing style');
  return style.textContent ?? '';
}

describe('bp-cart-stepper', () => {
  it('renders a labelled counter with ≥44px buttons and aria-labels', () => {
    const stepper = makeStepper({ value: '2' });
    expect(decButton(stepper).getAttribute('aria-label')).toBe('Un carro menos');
    expect(incButton(stepper).getAttribute('aria-label')).toBe('Un carro más');
    expect(input(stepper).getAttribute('aria-label')).toBe('Carros');
    expect(input(stepper).value).toBe('2');
    const style = styleText(stepper);
    expect(style).toContain('min-height: 44px');
    expect(style).toContain('min-width: 44px');
  });

  it('increments and emits change with the new value', () => {
    const stepper = makeStepper({ value: '1' });
    const { events } = collectChanges(stepper);
    incButton(stepper).click();
    expect(events).toEqual([{ value: 2 }]);
    expect(input(stepper).value).toBe('2');
  });

  it('decrements but never below the minimum, without emitting change', () => {
    const stepper = makeStepper({ value: '0', min: '0' });
    const { events } = collectChanges(stepper);
    decButton(stepper).click();
    expect(events).toEqual([]);
    expect(input(stepper).value).toBe('0');
  });

  it('clamps at the maximum without emitting change beyond it', () => {
    const stepper = makeStepper({ value: '9', max: '9' });
    const { events } = collectChanges(stepper);
    incButton(stepper).click();
    expect(events).toEqual([]);
    expect(input(stepper).value).toBe('9');
  });

  it('emits change when a typed value is committed and clamps it', () => {
    const stepper = makeStepper({ value: '3', max: '9' });
    const { events } = collectChanges(stepper);
    const field = input(stepper);
    field.value = '12';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(events).toEqual([{ value: 9 }]);
    expect(field.value).toBe('9');
    field.value = '5';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(events[1]).toEqual({ value: 5 });
  });

  it('ignores non-numeric typed input without emitting change', () => {
    const stepper = makeStepper({ value: '3' });
    const { events } = collectChanges(stepper);
    const field = input(stepper);
    field.value = 'abc';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect(events).toEqual([]);
    expect(field.value).toBe('3');
  });

  it('re-renders when the value attribute changes', async () => {
    const stepper = makeStepper({ value: '3' });
    stepper.setAttribute('value', '7');
    await settled();
    expect(input(stepper).value).toBe('7');
  });
});

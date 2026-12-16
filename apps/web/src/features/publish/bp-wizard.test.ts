// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import './bp-wizard.js';
import type { BpWizard } from './bp-wizard.js';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const STEPS = JSON.stringify([
  { id: 'base', title: 'Fecha y camión' },
  { id: 'stops', title: 'Tiendas y tipos' },
]);

function makeWizard(): BpWizard {
  const el = document.createElement('bp-wizard') as BpWizard;
  el.setAttribute('steps', STEPS);
  document.body.append(el);
  return el;
}

const nextButton = (wizard: BpWizard): HTMLButtonElement => {
  const button = wizard.querySelector<HTMLButtonElement>('button.wizard-next');
  if (!button) throw new Error('missing next button');
  return button;
};

const backButton = (wizard: BpWizard): HTMLButtonElement => {
  const button = wizard.querySelector<HTMLButtonElement>('button.wizard-back');
  if (!button) throw new Error('missing back button');
  return button;
};

const statusText = (wizard: BpWizard): string =>
  wizard.querySelector('.wizard-status')?.textContent ?? '';

describe('bp-wizard', () => {
  it('renders the first step status and hides the back button', async () => {
    const wizard = makeWizard();
    await settled();
    expect(statusText(wizard)).toBe('Paso 1 de 2: Fecha y camión');
    expect(backButton(wizard).hidden).toBe(true);
  });

  it('emits next and advances when not cancelled', async () => {
    const wizard = makeWizard();
    await settled();
    const events: string[] = [];
    wizard.addEventListener('next', (event) => {
      events.push(String((event as CustomEvent).detail?.step));
    });
    nextButton(wizard).click();
    expect(events).toEqual(['base']);
    expect(statusText(wizard)).toBe('Paso 2 de 2: Tiendas y tipos');
  });

  it('stays on the step when the host cancels next (invalid input)', async () => {
    const wizard = makeWizard();
    await settled();
    wizard.addEventListener('next', (event) => event.preventDefault());
    nextButton(wizard).click();
    expect(statusText(wizard)).toBe('Paso 1 de 2: Fecha y camión');
  });

  it('goes back with the Anterior button', async () => {
    const wizard = makeWizard();
    await settled();
    nextButton(wizard).click();
    backButton(wizard).click();
    expect(statusText(wizard)).toBe('Paso 1 de 2: Fecha y camión');
  });

  it('labels the last step button Finalizar and emits finish, cancelable', async () => {
    const wizard = makeWizard();
    await settled();
    nextButton(wizard).click();
    expect(nextButton(wizard).textContent).toBe('Finalizar');

    const events: string[] = [];
    wizard.addEventListener('finish', (event) => {
      events.push(String((event as CustomEvent).detail?.step));
    });
    nextButton(wizard).click();
    expect(events).toEqual(['stops']);

    // Cancelled finish keeps the wizard on the last step.
    wizard.addEventListener('finish', (event) => event.preventDefault());
    nextButton(wizard).click();
    expect(statusText(wizard)).toBe('Paso 2 de 2: Tiendas y tipos');
  });

  it('gives the host a stable body container that survives navigation', async () => {
    const wizard = makeWizard();
    await settled();
    const marker = document.createElement('p');
    marker.textContent = 'contenido';
    wizard.body.append(marker);
    nextButton(wizard).click();
    backButton(wizard).click();
    expect(wizard.body.contains(marker)).toBe(true);
  });

  it('updates the status when the host moves the step programmatically', async () => {
    const wizard = makeWizard();
    await settled();
    wizard.stepIndex = 1;
    await settled();
    expect(statusText(wizard)).toBe('Paso 2 de 2: Tiendas y tipos');
  });

  it('keeps buttons and text on the accessible budgets', async () => {
    const wizard = makeWizard();
    await settled();
    const style = wizard.querySelector('style')?.textContent ?? '';
    expect(style).toContain('min-height: 44px');
    expect(style).toContain('min-width: 44px');
    expect(style).toContain(':focus-visible');
  });

  it('announces navigation through an aria-live status', async () => {
    const wizard = makeWizard();
    await settled();
    expect(wizard.querySelector('.wizard-status')?.getAttribute('aria-live')).toBe('polite');
  });
});

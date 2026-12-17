// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import './ruta-view.js';

const waitFor = async (predicate: () => boolean): Promise<void> => {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('condition not met before deadline');
};

interface ContextShape {
  readonly trucks?: readonly { readonly id: string; readonly label: string }[];
  readonly clients?: readonly { readonly id: string; readonly name: string }[];
  readonly defaultTruckId?: string | null;
  readonly defaultClientId?: string | null;
}

describe('bp-ruta-view · driver context', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('loads trucks, clients and defaults from the API into publish and refuel homes', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (body: unknown): Response =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      if (url.includes('/api/v1/me')) {
        return json({
          id: 'u1',
          role: 'driver',
          name: 'Driver',
          email: 'd@example.com',
          defaultTruckId: 't1',
          defaultClientId: 'c1',
          clients: [{ id: 'c1', name: 'Client One' }],
        });
      }
      if (url.includes('/api/v1/trucks')) {
        return json({ trucks: [{ id: 't1', label: '1234-ABC' }] });
      }
      return new Response('{}', { status: 404 });
    });

    const view = document.createElement('bp-ruta-view');
    document.body.append(view);

    view.querySelector<HTMLButtonElement>('[data-entry="publish"]')?.click();
    await waitFor(() => view.querySelector('bp-publish-home') !== null);
    const publish = view.querySelector('bp-publish-home') as HTMLElement & {
      context: ContextShape;
    };
    await waitFor(() => (publish.context.trucks?.length ?? 0) > 0);
    expect(publish.context.trucks?.[0]?.id).toBe('t1');
    expect(publish.context.clients?.[0]?.id).toBe('c1');
    expect(publish.context.defaultTruckId).toBe('t1');
    expect(publish.context.defaultClientId).toBe('c1');

    view.querySelector<HTMLButtonElement>('[data-entry="refuel"]')?.click();
    await waitFor(() => view.querySelector('bp-refuel-home') !== null);
    const refuel = view.querySelector('bp-refuel-home') as HTMLElement & { context: ContextShape };
    await waitFor(() => (refuel.context.trucks?.length ?? 0) > 0);
    expect(refuel.context.trucks?.[0]?.id).toBe('t1');
  });
});

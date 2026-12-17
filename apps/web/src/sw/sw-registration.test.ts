// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './sw-registration.js';
import type { ServiceWorkerUpdate } from './sw-registration.js';

type Listener = (event: { type: string; target?: unknown }) => void;

class FakeServiceWorker {
  #state = 'installing';
  readonly #listeners = new Map<string, Set<Listener>>();
  readonly messages: unknown[] = [];

  get state(): string {
    return this.#state;
  }

  set state(next: string) {
    this.#state = next;
    for (const listener of this.#listeners.get('statechange') ?? []) {
      listener({ type: 'statechange', target: this });
    }
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.#listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.#listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.#listeners.get(type)?.delete(listener);
  }

  postMessage(message: unknown): void {
    this.messages.push(message);
  }
}

interface FakeRegistration {
  installing: FakeServiceWorker | null;
  readonly listeners: Map<string, Set<Listener>>;
  addEventListener: (type: string, listener: Listener) => void;
  dispatch: (type: string) => void;
}

const makeRegistration = (installing: FakeServiceWorker | null): FakeRegistration => {
  const listeners = new Map<string, Set<Listener>>();
  return {
    installing,
    listeners,
    addEventListener: (type, listener) => {
      const set = listeners.get(type) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(type, set);
    },
    dispatch: (type) => {
      for (const listener of listeners.get(type) ?? []) {
        listener({ type });
      }
    },
  };
};

interface ContainerHarness {
  readonly container: ServiceWorkerContainer;
  readonly controllerchangeListeners: Set<Listener>;
  emitControllerchange: () => void;
}

const installFakeContainer = (
  registration: FakeRegistration,
  withController: boolean,
): ContainerHarness => {
  const controllerchangeListeners = new Set<Listener>();
  const container = {
    controller: withController ? ({} as ServiceWorker) : null,
    register: vi.fn(async () => registration),
    addEventListener: (type: string, listener: Listener) => {
      if (type === 'controllerchange') controllerchangeListeners.add(listener);
    },
    removeEventListener: (type: string, listener: Listener) => {
      if (type === 'controllerchange') controllerchangeListeners.delete(listener);
    },
  } as unknown as ServiceWorkerContainer;
  Object.defineProperty(navigator, 'serviceWorker', {
    value: container,
    configurable: true,
  });
  return {
    container,
    controllerchangeListeners,
    emitControllerchange: () => {
      for (const listener of controllerchangeListeners) listener({ type: 'controllerchange' });
    },
  };
};

const reloadStub = (): { calls: number; restore: () => void } => {
  let calls = 0;
  const original = window.location.reload;
  window.location.reload = () => {
    calls += 1;
  };
  return {
    get calls() {
      return calls;
    },
    restore: () => (window.location.reload = original),
  };
};

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('registerServiceWorker', () => {
  it('resolves null when serviceWorker is unsupported (happy-dom, tests)', async () => {
    const outcome = await registerServiceWorker();
    expect(outcome.registration).toBeNull();
  });

  it('registers the worker script at the root scope', async () => {
    const harness = installFakeContainer(makeRegistration(null), false);
    const outcome = await registerServiceWorker();
    expect(harness.container.register).toHaveBeenCalledWith('sw.js');
    expect(outcome.registration).not.toBeNull();
    expect(outcome.update).toBeUndefined();
  });

  it('reports a ready update when the installed worker arrives while controlled', async () => {
    const worker = new FakeServiceWorker();
    const registration = makeRegistration(worker);
    installFakeContainer(registration, true);
    const updates: ServiceWorkerUpdate[] = [];
    await registerServiceWorker({ onUpdateReady: (update) => updates.push(update) });
    registration.dispatch('updatefound');
    worker.state = 'installed';
    expect(updates).toHaveLength(1);
    updates[0]?.activate();
    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });

  it('does not report an update on the very first install (no controller yet)', async () => {
    const worker = new FakeServiceWorker();
    const registration = makeRegistration(worker);
    installFakeContainer(registration, false);
    const updates: ServiceWorkerUpdate[] = [];
    await registerServiceWorker({ onUpdateReady: (update) => updates.push(update) });
    registration.dispatch('updatefound');
    worker.state = 'installed';
    expect(updates).toHaveLength(0);
  });

  it('reloads once after the activated update takes control', async () => {
    const worker = new FakeServiceWorker();
    const registration = makeRegistration(worker);
    const harness = installFakeContainer(registration, true);
    const updates: ServiceWorkerUpdate[] = [];
    const reload = reloadStub();
    try {
      await registerServiceWorker({ onUpdateReady: (update) => updates.push(update) });
      registration.dispatch('updatefound');
      worker.state = 'installed';
      updates[0]?.activate();

      harness.emitControllerchange();
      harness.emitControllerchange();
      expect(reload.calls).toBe(1);
    } finally {
      reload.restore();
    }
  });

  it('does not reload before an update was accepted', async () => {
    const registration = makeRegistration(null);
    const harness = installFakeContainer(registration, false);
    const reload = reloadStub();
    try {
      await registerServiceWorker({ onUpdateReady: () => undefined });
      harness.emitControllerchange();
      expect(reload.calls).toBe(0);
    } finally {
      reload.restore();
    }
  });
});

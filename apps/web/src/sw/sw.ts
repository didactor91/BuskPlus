/**
 * BuskPlu service worker (T-025, TDD §5.3 · RFC §4.2 offline).
 *
 * Own worker per ADR-006 (no Workbox, no new dependencies):
 * - install: precache the app shell (document, manifest, icons);
 * - activate: purge caches of previous versions and claim clients;
 * - fetch: strategy per `selectStrategy` — cache-first hashed assets,
 *   stale-while-revalidate for stores/facilities, network-first with
 *   cached-shell fallback for the rest;
 * - message: explicit `SKIP_WAITING` from a client controls updates
 *   (the worker never takes over silently on its own).
 *
 * The worker scope types are modelled structurally here because the app
 * tsconfig compiles with the DOM lib only (no `WebWorker` lib).
 */

import {
  PRECACHE_NAME,
  RUNTIME_NAME,
  SHELL_URLS,
  handleFetch,
  offlineResponse,
  purgeOutdatedCaches,
  selectStrategy,
} from './sw-core.js';
import type { CachesLike } from './sw-core.js';

interface WaitUntilEvent {
  readonly waitUntil: (promise: Promise<unknown>) => void;
}

type InstallEvent = WaitUntilEvent;

type ActivateEvent = WaitUntilEvent;

interface FetchEvent extends WaitUntilEvent {
  readonly request: Request;
  readonly respondWith: (response: Promise<Response> | Response) => void;
}

interface MessageEventLike {
  readonly data?: unknown;
}

interface WorkerScope {
  readonly location: { readonly origin: string };
  skipWaiting: () => Promise<void>;
  readonly clients: { claim: () => Promise<void> };
  addEventListener(type: 'install', listener: (event: InstallEvent) => void): void;
  addEventListener(type: 'activate', listener: (event: ActivateEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
}

const sw = self as unknown as WorkerScope;
const workerCaches = caches as unknown as CachesLike & {
  keys: () => Promise<string[]>;
  delete: (name: string) => Promise<boolean>;
};

const KEEP: readonly string[] = [PRECACHE_NAME, RUNTIME_NAME];

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE_NAME);
      // The document is essential; the rest is best-effort so a single
      // missing icon can never block activation.
      await cache.put('./', await fetch('./', { cache: 'no-cache' }));
      await Promise.allSettled(
        SHELL_URLS.filter((url) => url !== './').map(async (url) => {
          const response = await fetch(url);
          if (response.ok) await cache.put(url, response);
        }),
      );
      // Hashed build assets (js/css chunks) from the Vite manifest: without
      // them the shell loads offline but the app never boots on a first run.
      try {
        const manifestResponse = await fetch('./precache-assets.json');
        if (manifestResponse.ok) {
          const assets = (await manifestResponse.json()) as unknown;
          if (Array.isArray(assets)) {
            await Promise.allSettled(
              assets
                .filter((url): url is string => typeof url === 'string')
                .map(async (url) => {
                  const response = await fetch(url);
                  if (response.ok) await cache.put(url, response);
                }),
            );
          }
        }
      } catch {
        // Manifest unavailable (older build): the shell cache still works.
      }
    })(),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await purgeOutdatedCaches(workerCaches, KEEP);
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', (event) => {
  const request = event.request;
  const strategy = selectStrategy({
    url: new URL(request.url),
    method: request.method,
    isNavigation: request.mode === 'navigate',
    origin: sw.location.origin,
  });
  if (strategy === 'bypass') return;
  event.respondWith(
    handleFetch({
      request,
      caches: workerCaches,
      strategy,
      navigationFallbackUrl: './index.html',
    }).catch(() => offlineResponse()),
  );
});

sw.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | undefined;
  if (data?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

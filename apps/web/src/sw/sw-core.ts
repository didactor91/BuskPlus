/**
 * Service worker core (T-025, TDD §5.3 — ADR-006: own worker, no Workbox).
 *
 * Pure, testable pieces: cache naming, strategy selection and the three
 * fetch handlers. `selectStrategy` encodes the TDD §5.3 policy:
 *
 * - cache-first for hashed build assets (immutable, versioned by URL);
 * - stale-while-revalidate for `/api/v1/stores` and `/api/v1/facilities/*`
 *   (catalogue data: show instantly offline, refresh in the background);
 * - bypass for every other `/api/` route (private data is never cached);
 * - network-first with cache fallback for the rest, including navigations,
 *   which fall back to the cached `index.html` shell.
 *
 * Handlers take an injected `CachesLike` facade and optional `fetchImpl`
 * so tests can drive them with fake Request/Response objects.
 */

/** Bumped manually whenever cached URLs change shape (shell, icons, APIs). */
export const CACHE_VERSION = 'v1';
export const CACHE_PREFIX = 'buskplu-';
export const PRECACHE_NAME = `${CACHE_PREFIX}precache-${CACHE_VERSION}`;
export const RUNTIME_NAME = `${CACHE_PREFIX}runtime-${CACHE_VERSION}`;

/** App-shell URLs precached on install; relative to the worker scope `/`. */
export const SHELL_URLS: readonly string[] = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

export type FetchStrategy = 'cache-first' | 'network-first' | 'stale-while-revalidate' | 'bypass';

export interface StrategyInput {
  readonly url: URL;
  readonly method: string;
  /** `request.mode === 'navigate'` for document requests. */
  readonly isNavigation: boolean;
  /** Origin of the page/worker; cross-origin traffic is bypassed. */
  readonly origin: string;
}

const API_SWP_PREFIXES: readonly string[] = ['/api/v1/stores', '/api/v1/facilities'];

export function selectStrategy(input: StrategyInput): FetchStrategy {
  if (input.method !== 'GET') return 'bypass';
  if (input.url.origin !== input.origin) return 'bypass';
  const path = input.url.pathname;
  if (API_SWP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return 'stale-while-revalidate';
  }
  // Private API (trips, refuels, auth, sync, admin): never cached — a shared
  // device must not serve one user's authenticated response to another.
  if (path === '/api' || path.startsWith('/api/')) return 'bypass';
  if (input.isNavigation) return 'network-first';
  if (path.startsWith('/assets/')) return 'cache-first';
  return 'network-first';
}

export interface CacheLike {
  match: (
    request: Request | string,
    options?: { readonly ignoreVary?: boolean },
  ) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
}

/** Module scripts are fetched with an `Origin` header, so cached responses carry `Vary: Origin`. */
const IGNORE_VARY = { ignoreVary: true } as const;

export interface CachesLike {
  open: (name: string) => Promise<CacheLike>;
}

export interface FetchHandlerOptions {
  readonly request: Request;
  readonly caches: CachesLike;
  readonly strategy: FetchStrategy;
  readonly cacheName?: string;
  /** Cached document served when an offline navigation has no exact match. */
  readonly navigationFallbackUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

const defaultFetch = (): typeof fetch => globalThis.fetch;

/** Minimal offline body returned when no cache entry can answer. */
export const offlineResponse = (): Response =>
  new Response('', { status: 503, statusText: 'Service Unavailable' });

async function putIfOk(cache: CacheLike, request: Request, response: Response): Promise<void> {
  if (response.ok && response.type !== 'opaque') {
    await cache.put(request, response.clone());
  }
}

export async function handleFetch(options: FetchHandlerOptions): Promise<Response> {
  const cacheName = options.cacheName ?? RUNTIME_NAME;
  const cache = await options.caches.open(cacheName);
  const fetchImpl = options.fetchImpl ?? defaultFetch();

  if (options.strategy === 'bypass') throw new Error('handleFetch called with strategy bypass');

  if (options.strategy === 'cache-first') {
    const cached =
      (await cache.match(options.request, IGNORE_VARY)) ??
      (await (await options.caches.open(PRECACHE_NAME)).match(options.request, IGNORE_VARY));
    if (cached) return cached;
    const fresh = await fetchImpl(options.request);
    await putIfOk(cache, options.request, fresh);
    return fresh;
  }

  if (options.strategy === 'stale-while-revalidate') {
    const cached = await cache.match(options.request);
    if (cached) {
      void revalidate(options.request, cache, fetchImpl);
      return cached;
    }
    const fresh = await fetchImpl(options.request);
    await putIfOk(cache, options.request, fresh);
    return fresh;
  }

  // network-first with cache fallback (navigations and the rest).
  try {
    const fresh = await fetchImpl(options.request);
    await putIfOk(cache, options.request, fresh);
    return fresh;
  } catch {
    const cached = await matchCachedFallback(options, cache);
    if (cached) return cached;
    return offlineResponse();
  }
}

/** Offline fallback: runtime cache first, then the precached shell installed by the worker. */
async function matchCachedFallback(
  options: FetchHandlerOptions,
  runtimeCache: CacheLike,
): Promise<Response | undefined> {
  const runtimeHit = await runtimeCache.match(options.request);
  if (runtimeHit) return runtimeHit;
  const precache = await options.caches.open(PRECACHE_NAME);
  const precacheHit = await precache.match(options.request);
  if (precacheHit) return precacheHit;
  if (!options.navigationFallbackUrl) return undefined;
  return (
    (await runtimeCache.match(options.navigationFallbackUrl)) ??
    (await precache.match(options.navigationFallbackUrl))
  );
}

/** Background refresh used by stale-while-revalidate; failures are ignored. */
export async function revalidate(
  request: Request,
  cache: CacheLike,
  fetchImpl: typeof fetch,
): Promise<void> {
  try {
    const fresh = await fetchImpl(request);
    await putIfOk(cache, request, fresh);
  } catch {
    // Stale data remains served; retry happens on the next fetch.
  }
}

/** Every prefixed cache name that is not part of the current version. */
export function outdatedCacheNames(all: readonly string[], keep: readonly string[]): string[] {
  return all.filter((name) => name.startsWith(CACHE_PREFIX) && !keep.includes(name));
}

/** Deletes old-version caches on activate; returns the names removed. */
export async function purgeOutdatedCaches(
  cachesLike: CachesLike & {
    keys: () => Promise<string[]>;
    delete: (name: string) => Promise<boolean>;
  },
  keep: readonly string[],
): Promise<string[]> {
  const names = await cachesLike.keys();
  const outdated = outdatedCacheNames(names, keep);
  for (const name of outdated) await cachesLike.delete(name);
  return outdated;
}

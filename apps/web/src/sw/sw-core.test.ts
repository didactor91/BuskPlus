import { describe, expect, it } from 'vitest';
import {
  CACHE_PREFIX,
  CACHE_VERSION,
  PRECACHE_NAME,
  RUNTIME_NAME,
  handleFetch,
  outdatedCacheNames,
  purgeOutdatedCaches,
  selectStrategy,
} from './sw-core.js';
import type { CachesLike } from './sw-core.js';

const ORIGIN = 'https://buskplu.test';

const makeRequest = (path: string, init?: RequestInit): Request =>
  new Request(`${ORIGIN}${path}`, init);

const makeResponse = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { 'content-type': 'text/plain' } });

/** Map-backed CacheStorage fake keyed by request URL. */
interface FakeHarness {
  readonly caches: CachesLike;
  readonly urls: (name: string) => string[];
  readonly put: (name: string, url: string, response: Response) => Promise<void>;
}

const makeCaches = (): FakeHarness => {
  const stores = new Map<string, Map<string, Response>>();
  const caches: CachesLike = {
    open: async (name) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        match: async (request) => store.get(typeof request === 'string' ? request : request.url),
        put: async (request, response) => {
          store.set(typeof request === 'string' ? request : request.url, response);
        },
      };
    },
  };
  return {
    caches,
    urls: (name) => [...(stores.get(name)?.keys() ?? [])],
    put: async (name, url, response) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      store.set(url, response);
    },
  };
};

/** Drains pending microtasks so fire-and-forget revalidation settles. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};

describe('sw-core: cache naming and versioning', () => {
  it('versions cache names with the shared cache version', () => {
    expect(CACHE_VERSION).toMatch(/^v\d+$/);
    expect(RUNTIME_NAME).toBe(`${CACHE_PREFIX}runtime-${CACHE_VERSION}`);
  });

  it('lists every prefixed cache that is not kept for deletion', () => {
    const all = [
      'buskplu-precache-v1',
      'buskplu-runtime-v1',
      'buskplu-precache-v0',
      'workbox-xyz',
      '',
    ];
    const keep = ['buskplu-precache-v1', 'buskplu-runtime-v1'];
    expect(outdatedCacheNames(all, keep)).toEqual(['buskplu-precache-v0']);
  });

  it('purges outdated caches through the caches facade', async () => {
    const deleted: string[] = [];
    const caches = {
      open: async () => ({ match: async () => undefined, put: async () => undefined }),
      keys: async () => ['buskplu-precache-v1', 'buskplu-precache-v0'],
      delete: async (name: string) => {
        deleted.push(name);
        return true;
      },
    };
    const purged = await purgeOutdatedCaches(caches, ['buskplu-precache-v1']);
    expect(purged).toEqual(['buskplu-precache-v0']);
    expect(deleted).toEqual(['buskplu-precache-v0']);
  });
});

describe('sw-core: selectStrategy (TDD §5.3)', () => {
  const strategyFor = (path: string, init?: { method?: string; isNavigation?: boolean }): string =>
    selectStrategy({
      url: new URL(`${ORIGIN}${path}`),
      method: init?.method ?? 'GET',
      isNavigation: init?.isNavigation ?? false,
      origin: ORIGIN,
    });

  it('network-first for navigations so offline falls back to the cached shell', () => {
    expect(strategyFor('/', { isNavigation: true })).toBe('network-first');
    expect(strategyFor('/ruta', { isNavigation: true })).toBe('network-first');
  });

  it('cache-first for hashed build assets', () => {
    expect(strategyFor('/assets/index-P2Xu9kJm.js')).toBe('cache-first');
    expect(strategyFor('/assets/app-Bx3kQ9lm.css')).toBe('cache-first');
    expect(strategyFor('/assets/index-P2Xu9kJm.js.map')).toBe('cache-first');
  });

  it('stale-while-revalidate for stores and facilities APIs', () => {
    expect(strategyFor('/api/v1/stores')).toBe('stale-while-revalidate');
    expect(strategyFor('/api/v1/facilities')).toBe('stale-while-revalidate');
    expect(strategyFor('/api/v1/facilities/girona-1')).toBe('stale-while-revalidate');
  });

  it('network-first with cache fallback for the rest', () => {
    expect(strategyFor('/manifest.webmanifest')).toBe('network-first');
    expect(strategyFor('/icons/icon-192.png')).toBe('network-first');
  });

  it('bypasses private API routes so they are never cached', () => {
    expect(strategyFor('/api/v1/trips')).toBe('bypass');
    expect(strategyFor('/api/v1/auth/login')).toBe('bypass');
    expect(strategyFor('/api/v1/me')).toBe('bypass');
    expect(strategyFor('/api/v1/sync')).toBe('bypass');
  });

  it('bypasses non-GET requests and cross-origin requests', () => {
    expect(strategyFor('/api/v1/stores', { method: 'POST' })).toBe('bypass');
    expect(
      selectStrategy({
        url: new URL('https://plusfresc.cat/wp-json/plusfresc-api/v1/shop-details/44'),
        method: 'GET',
        isNavigation: false,
        origin: ORIGIN,
      }),
    ).toBe('bypass');
  });
});

describe('sw-core: cache-first handler', () => {
  it('serves the cached response without touching the network', async () => {
    const harness = makeCaches();
    await harness.put(RUNTIME_NAME, `${ORIGIN}/assets/a-12345678.js`, makeResponse('cached-js'));
    let networkCalls = 0;
    const response = await handleFetch({
      request: makeRequest('/assets/a-12345678.js'),
      caches: harness.caches,
      strategy: 'cache-first',
      fetchImpl: async () => {
        networkCalls += 1;
        return makeResponse('network-js');
      },
    });
    expect(await response.text()).toBe('cached-js');
    expect(networkCalls).toBe(0);
  });

  it('fetches and caches on miss, then serves from cache next time', async () => {
    const harness = makeCaches();
    const request = makeRequest('/assets/b-87654321.js');
    const first = await handleFetch({
      request,
      caches: harness.caches,
      strategy: 'cache-first',
      fetchImpl: async () => makeResponse('fresh-js'),
    });
    expect(await first.text()).toBe('fresh-js');
    expect(harness.urls(RUNTIME_NAME)).toEqual([request.url]);
    const second = await handleFetch({
      request,
      caches: harness.caches,
      strategy: 'cache-first',
      fetchImpl: async () => {
        throw new Error('network must not be used');
      },
    });
    expect(await second.text()).toBe('fresh-js');
  });
});

describe('sw-core: network-first handler', () => {
  it('prefers the network and caches the fresh response', async () => {
    const harness = makeCaches();
    const request = makeRequest('/api/v1/trips');
    const response = await runNetworkFirst(harness, request, async () => makeResponse('live'));
    expect(await response.text()).toBe('live');
    expect(harness.urls(RUNTIME_NAME)).toEqual([request.url]);
  });

  it('falls back to the cached response when the network fails', async () => {
    const harness = makeCaches();
    const request = makeRequest('/api/v1/trips');
    await harness.put(RUNTIME_NAME, request.url, makeResponse('cached'));
    const response = await runNetworkFirst(harness, request, async () => {
      throw new Error('offline');
    });
    expect(await response.text()).toBe('cached');
  });

  it('serves the cached index.html fallback for offline navigations', async () => {
    const harness = makeCaches();
    await harness.put(RUNTIME_NAME, `${ORIGIN}/index.html`, makeResponse('<html>shell</html>'));
    const response = await runNetworkFirst(
      harness,
      makeRequest('/plan'),
      async () => {
        throw new Error('offline');
      },
      `${ORIGIN}/index.html`,
    );
    expect(await response.text()).toBe('<html>shell</html>');
  });

  it('serves the precached shell from the fallback cache for offline navigations', async () => {
    const harness = makeCaches();
    await harness.put(
      PRECACHE_NAME,
      `${ORIGIN}/index.html`,
      makeResponse('<html>precached</html>'),
    );
    const response = await handleFetch({
      request: makeRequest('/plan'),
      caches: harness.caches,
      strategy: 'network-first',
      navigationFallbackUrl: `${ORIGIN}/index.html`,
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    expect(await response.text()).toBe('<html>precached</html>');
  });

  it('fails with an offline response when there is neither network nor cache', async () => {
    const harness = makeCaches();
    const response = await runNetworkFirst(harness, makeRequest('/plan'), async () => {
      throw new Error('offline');
    });
    expect(response.status).toBe(503);
  });
});

describe('sw-core: stale-while-revalidate handler', () => {
  it('returns the cache immediately and revalidates in the background', async () => {
    const harness = makeCaches();
    const request = makeRequest('/api/v1/stores');
    await harness.put(RUNTIME_NAME, request.url, makeResponse('stale-stores'));
    const response = await runSwar(harness, request, async () => makeResponse('fresh-stores'));
    expect(await response.text()).toBe('stale-stores');
    await flush();
    const updated = await harness.caches.open(RUNTIME_NAME).then((cache) => cache.match(request));
    expect(updated && (await updated.text())).toBe('fresh-stores');
  });

  it('goes to the network and caches when there is nothing cached', async () => {
    const harness = makeCaches();
    const request = makeRequest('/api/v1/facilities/girona-1');
    const response = await runSwar(harness, request, async () => makeResponse('live-facilities'));
    expect(await response.text()).toBe('live-facilities');
    expect(harness.urls(RUNTIME_NAME)).toEqual([request.url]);
  });

  it('returns the stale response even when revalidation fails', async () => {
    const harness = makeCaches();
    const request = makeRequest('/api/v1/stores');
    await harness.put(RUNTIME_NAME, request.url, makeResponse('stale'));
    const response = await runSwar(harness, request, async () => {
      throw new Error('offline');
    });
    expect(await response.text()).toBe('stale');
  });
});

async function runNetworkFirst(
  harness: FakeHarness,
  request: Request,
  fetchImpl: (input: RequestInfo) => Promise<Response>,
  fallbackUrl?: string,
): Promise<Response> {
  return handleFetch({
    request,
    caches: harness.caches,
    strategy: 'network-first',
    fetchImpl: fetchImpl as typeof fetch,
    navigationFallbackUrl: fallbackUrl,
  });
}

async function runSwar(
  harness: FakeHarness,
  request: Request,
  fetchImpl: (input: RequestInfo) => Promise<Response>,
): Promise<Response> {
  return handleFetch({
    request,
    caches: harness.caches,
    strategy: 'stale-while-revalidate',
    fetchImpl: fetchImpl as typeof fetch,
  });
}

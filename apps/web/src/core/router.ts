/**
 * History API router with declarative routes (TDD §5.1).
 * Each route declares a lazy `load()` factory; on navigation the factory
 * runs, the outlet is swapped and focus is placed on the new view.
 */

export interface RouteDefinition {
  /** Exact path, e.g. `/tiendas`. `/` is the root route. */
  readonly path: string;
  /** Lazy loader per route; resolves the element to mount. */
  readonly load: () => Promise<HTMLElement>;
  /** Document title for this route (default: normalized path). */
  readonly title?: string;
}

export interface RouterOptions {
  readonly outlet: HTMLElement;
  readonly routes: readonly RouteDefinition[];
  /** Path to fall back to for unknown locations. */
  readonly fallbackPath: string;
}

export interface Router {
  /** Begin observing history; mounts `location.pathname`. */
  start(): void;
  /** Stop observing and release listeners. */
  destroy(): void;
  /** Push the path into history and mount its route. */
  navigate(path: string, options?: { readonly replace?: boolean }): Promise<void>;
  /** Resolves when the in-flight navigation has finished mounting. */
  navigationDone(): Promise<void>;
  /** Path of the route route currently mounted. */
  readonly current: string;
}

const normalizePath = (raw: string): string => {
  const trimmed = raw.split('?')[0]?.split('#')[0] ?? '/';
  if (!trimmed.startsWith('/')) return `/${trimmed}`;
  const withoutTrailing = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
  return withoutTrailing === '' ? '/' : withoutTrailing;
};

const appTitle = (title: string, route: RouteDefinition | undefined): string => {
  const base = route?.title ?? (normalizePath(title).slice(1) || 'BuskPlu');
  return `${base} · BuskPlu`;
};

const focusableView = (mounted: HTMLElement): HTMLElement | null => {
  const explicit = mounted.querySelector<HTMLElement>('[data-focus]');
  if (explicit) return explicit;
  const heading = mounted.querySelector<HTMLElement>('h1, h2, h3');
  return heading ?? null;
};

export function createRouter(options: RouterOptions): Router {
  const { outlet, routes, fallbackPath } = options;
  let started = false;
  let currentPath = '';
  let pendingNavigation: Promise<void> = Promise.resolve();
  let navigationEpoch = 0;

  const findRoute = (path: string): RouteDefinition | undefined => {
    const normalized = normalizePath(path);
    return routes.find((route) => normalizePath(route.path) === normalized);
  };

  const mountRoute = async (path: string): Promise<void> => {
    const route = findRoute(path) ?? findRoute(fallbackPath);
    if (!route) return;
    const epoch = navigationEpoch;
    const mounted = await route.load();
    if (epoch !== navigationEpoch || !started) return;
    outlet.replaceChildren(mounted);
    currentPath =
      normalizePath(path) === normalizePath(route.path)
        ? normalizePath(path)
        : normalizePath(fallbackPath);
    document.title = appTitle(currentPath, findRoute(currentPath));
    const target = focusableView(mounted) ?? outlet;
    if (!(target instanceof HTMLElement)) return;
    if (target === outlet && !target.hasAttribute('tabindex'))
      target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };

  const onPopState = (): void => {
    navigationEpoch += 1;
    const epoch = navigationEpoch;
    void (async () => {
      await mountRoute(normalizePath(location.pathname));
      if (epoch === navigationEpoch) pendingNavigation = Promise.resolve();
    })();
  };

  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return;
    const anchor =
      (event.target ?? event.currentTarget) instanceof Element
        ? (event.target as Element).closest('a[data-route]')
        : null;
    if (!anchor) return;
    const path = anchor.getAttribute('href');
    if (path === null) return;
    event.preventDefault();
    void router.navigate(path);
  };

  const router: Router = {
    start: (): void => {
      if (started) return;
      started = true;
      navigationEpoch += 1;
      const path = normalizePath(location.pathname);
      const epoch = navigationEpoch;
      pendingNavigation = mountRoute(path).then(() => {
        if (epoch === navigationEpoch) pendingNavigation = Promise.resolve();
      });
      window.addEventListener('popstate', onPopState);
      document.addEventListener('click', onClick);
    },

    destroy: (): void => {
      if (!started) return;
      started = false;
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('click', onClick);
    },

    navigate: async (path: string, navOptions?: { readonly replace?: boolean }): Promise<void> => {
      const next = normalizePath(path);
      if (next === currentPath) return;
      navigationEpoch += 1;
      const head = navOptions?.replace ? history.replaceState : history.pushState;
      head.call(history, null, '', next);
      const epoch = navigationEpoch;
      pendingNavigation = mountRoute(next).then(() => {
        if (epoch === navigationEpoch) pendingNavigation = Promise.resolve();
      });
      await pendingNavigation;
    },

    navigationDone: async (): Promise<void> => {
      await pendingNavigation;
    },

    get current(): string {
      return currentPath;
    },
  };

  return router;
}

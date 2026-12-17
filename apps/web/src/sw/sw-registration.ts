/**
 * Service worker registration for `main.ts` (T-025).
 *
 * Guarded for environments without `navigator.serviceWorker` (tests,
 * happy-dom, very old browsers). Updates are controlled, never silent:
 * when a new worker reaches `installed` while a page controller exists,
 * `onUpdateReady` receives an `activate()` handle that posts
 * `SKIP_WAITING`; the reload only happens after that explicit consent,
 * once the activated worker takes control.
 */

export interface ServiceWorkerUpdate {
  /** Ask the waiting worker to skipWaiting (it will then take control). */
  activate: () => void;
}

export interface RegisterOptions {
  /** Worker script URL; the built worker lives at the root (`sw.js`). */
  readonly scriptUrl?: string;
  /** Called when a new version is waiting to be activated. */
  readonly onUpdateReady?: (update: ServiceWorkerUpdate) => void;
}

export interface RegistrationOutcome {
  /** null when service workers are unavailable or registration failed. */
  readonly registration: ServiceWorkerRegistration | null;
  /** Present while an update is ready to be accepted. */
  readonly update?: ServiceWorkerUpdate;
}

const skipWaitingMessage = { type: 'SKIP_WAITING' } as const;

export async function registerServiceWorker(
  options: RegisterOptions = {},
): Promise<RegistrationOutcome> {
  if (!('serviceWorker' in navigator)) return { registration: null };

  let acceptedUpdate = false;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!acceptedUpdate || reloading) return;
    reloading = true;
    window.location.reload();
  });

  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register(options.scriptUrl ?? 'sw.js');
  } catch {
    return { registration: null };
  }

  const onUpdateReady = options.onUpdateReady;
  if (onUpdateReady) {
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state !== 'installed') return;
        if (!navigator.serviceWorker.controller) return; // first install: no takeover
        onUpdateReady({
          activate: () => {
            acceptedUpdate = true;
            void installing.postMessage(skipWaitingMessage);
          },
        });
      });
    });
  }

  return { registration };
}

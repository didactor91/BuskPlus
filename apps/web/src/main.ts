/// <reference types="vite/client" />

import './app/app.js';
import { registerServiceWorker } from './sw/sw-registration.js';

// PWA (T-025): the built worker is emitted at the root as `sw.js`.
// Registration is guarded for environments without serviceWorker support
// (tests, happy-dom) and skipped in dev, where Vite serves unbundled
// modules and precaching dev URLs would be wrong; test offline via
// `vite preview` on the production build.
if (import.meta.env.PROD) {
  void registerServiceWorker({
    onUpdateReady: (update) => {
      window.dispatchEvent(
        new CustomEvent('bp-sw-update-ready', { detail: { activate: update.activate } }),
      );
    },
  });
}

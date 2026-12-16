import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// T-025: the app builds as usual from index.html; the service worker
// (apps/web/src/sw/sw.ts) is a second entry bundled without code-splitting
// into a single classic script at the root (`sw.js`), so its scope is `/`
// and every strategy helper is inlined. The manifest and icons are static
// assets copied from public/.
export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        sw: fileURLToPath(new URL('./src/sw/sw.ts', import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});

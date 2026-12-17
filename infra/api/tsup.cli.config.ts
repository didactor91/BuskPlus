/**
 * tsup config for the container migration/seed CLI (infra/api/migrate-cli.ts).
 * Copied to apps/api/ only at image build time (infra/Dockerfile.api); it is
 * not part of the repository source tree.
 *
 * Bundles @buskplu/* and zod (schema ships TS sources, so they must not stay
 * external); `postgres` stays external and resolves from /app/node_modules.
 */
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { 'migrate-cli': 'src/migrate-cli.ts' },
  format: ['esm'],
  target: 'node22',
  outDir: 'dist-cli',
  clean: true,
  sourcemap: true,
  noExternal: [/^@buskplu\//, 'zod'],
});

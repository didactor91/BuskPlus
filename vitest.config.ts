import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/main.ts', 'apps/api/src/index.ts', 'apps/api/src/db/testdb.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        'packages/domain/src/**': {
          lines: 90,
          statements: 90,
          functions: 90,
          branches: 90,
        },
        'apps/api/src/**': {
          lines: 80,
          statements: 80,
          functions: 80,
          branches: 80,
        },
      },
    },
  },
});

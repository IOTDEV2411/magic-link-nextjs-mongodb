import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = fileURLToPath(new URL('./', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      reporter: ['text', 'text-summary', 'cobertura'],
      include: ['lib/**/*.ts', 'app/api/**/*.ts', 'proxy.ts'],
      exclude: ['**/*.d.ts', 'tests/**', 'scripts/**'],
      thresholds: {
        lines: 60,
        statements: 60,
        functions: 60,
        branches: 50,
        'lib/**/*.ts': {
          lines: 70,
          statements: 70,
          functions: 70,
          branches: 60,
        },
      },
    },
  },
});

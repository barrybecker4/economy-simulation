import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@economy-simulation/core': path.join(root, 'packages/core/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    exclude: ['**/*.integration.test.ts'],
    environment: 'node',
    // Default scale is 4,000 households; multi-seed sims need more than 15s even alone.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Fork workers block birpc onTaskUpdate during multi-minute synchronous sims; threads avoid false exit 1.
    pool: 'threads',
    // Cap parallelism so several full-scale sims do not time out by starving each other.
    maxWorkers: 2,
  },
});

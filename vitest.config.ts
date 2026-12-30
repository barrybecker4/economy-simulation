import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

/** `fast` (default) | `slow` | `all` — see package.json test scripts. */
const suite = process.env.VITEST_SUITE ?? 'fast';

const fastInclude = ['packages/*/src/**/*.test.ts'];
const slowInclude = ['packages/*/src/**/*.slow.test.ts'];

function suiteOptions(): {
  include: string[];
  exclude: string[];
  testTimeout: number;
  hookTimeout: number;
  maxWorkers?: number;
} {
  if (suite === 'slow') {
    return {
      include: slowInclude,
      exclude: ['**/*.integration.test.ts'],
      testTimeout: 600_000,
      hookTimeout: 600_000,
      maxWorkers: 2,
    };
  }
  if (suite === 'all') {
    return {
      include: [...fastInclude, ...slowInclude],
      exclude: ['**/*.integration.test.ts'],
      testTimeout: 600_000,
      hookTimeout: 600_000,
      maxWorkers: 2,
    };
  }
  // Fast CI suite: unit tests and small sims only.
  return {
    include: fastInclude,
    exclude: ['**/*.slow.test.ts', '**/*.integration.test.ts'],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  };
}

export default defineConfig({
  resolve: {
    alias: {
      '@economy-simulation/core': path.join(root, 'packages/core/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    // Fork workers block birpc onTaskUpdate during multi-minute synchronous sims; threads avoid false exit 1.
    pool: 'threads',
    ...suiteOptions(),
  },
});

import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'smoke',
          include: ['test/**/*.e2e.spec.ts'],
          exclude: ['test/**/*.pipeline.e2e.spec.ts'],
          setupFiles: ['test/setup-e2e.ts'],
          testTimeout: 60_000,
          hookTimeout: 90_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'pipeline',
          include: ['test/**/*.pipeline.e2e.spec.ts'],
          setupFiles: ['test/setup-pipeline-e2e.ts'],
          testTimeout: 600_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
});

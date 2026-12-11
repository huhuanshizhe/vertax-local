import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: 'node',
    // 全局加载仓库根 .env.local（基于 __dirname 定位，不依赖 cwd），真跑用例无需各自 loadEnvLocal
    setupFiles: ['src/common/testing/setup-env.ts'],
    // 邻接优先：新测试放 src/<module>/tests/；旧 test/ 目录渐进迁移，暂保留兼容。
    include: ['src/**/tests/**/*.spec.ts', 'test/**/*.spec.ts'],
    exclude: ['test/**/*.e2e.spec.ts', 'node_modules/**', 'dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      // 只统计后端业务源码，排除测试自身、入口装配、外部依赖
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/tests/**',
        'src/common/testing/**',
        'src/main.ts',
        'src/worker.ts',
        'src/worker.module.ts',
        'src/**/*.d.ts',
      ],
      all: false,
    },
  },
});

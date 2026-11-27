import { defineConfig } from 'vitest/config';

/**
 * 单测配置（纯 Node 环境，算法层不依赖 DOM）。
 * 性能断言用 performance.now()，因此超时给得比较宽松，避免繁忙机器上的假失败。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.spec.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});

/**
 * 触摸验收专用 vite 配置：与并行 worker 的 dev server 隔离依赖优化缓存
 * （共享 node_modules/.vite 会互相触发 504 Outdated Optimize Dep）。
 */
import { defineConfig, mergeConfig } from 'vite';
import baseConfig from '../vite.config';

export default mergeConfig(
  baseConfig,
  defineConfig({
    cacheDir: 'node_modules/.vite-touch',
    server: {
      port: 5201,
      strictPort: true,
    },
  }),
);

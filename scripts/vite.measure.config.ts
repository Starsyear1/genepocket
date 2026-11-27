/**
 * 测量专用 vite 配置（不进构建）：
 * 与根 vite.config.ts 相同，仅把 cacheDir 指到独立目录，
 * 避免沙箱 bulk-delete 防护中断 vite 的依赖预优化（scripts/measure-*.mjs 用）。
 */
import { defineConfig } from 'vite';
import baseConfig from '../vite.config';

const merged =
  typeof baseConfig === 'function'
    ? baseConfig({ command: 'serve', mode: 'development' })
    : baseConfig;

export default defineConfig({
  // @ts-expect-error 合并基础配置（形态由根配置决定）
  ...merged,
  cacheDir: 'node_modules/.vite-measure',
  server: { port: 5199, strictPort: true },
});

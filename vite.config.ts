/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Vite 构建配置。
 *
 * `base: './'` 是硬性要求：Capacitor 用 `file://` 加载产物，
 * 绝对路径 `/assets/...` 会指向 Android 文件系统根目录 → 白屏。
 *
 * 测试配置单独放在 `vitest.config.ts`：vitest 2.x 自带一份 vite，
 * 混在同一个文件里会让插件类型（PluginOption）来自两个不同的 vite 实例而报错。
 */
export default defineConfig({
  base: './',
  // 关于页版本号直接来自 package.json（npm script 注入），不手写常量
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0'),
  },
  plugins: [react()],
  build: {
    outDir: 'dist',
    // 清理由 scripts/build-apk.sh 用 rm -rf 完成；vite 自带 emptyOutDir 在部分
    // 沙箱/安全软件环境会被「批量删除确认」拦截，关闭后行为可控
    emptyOutDir: false,
    // Android WebView 兼容：不产出顶层 await / 最新语法
    target: 'es2020',
    sourcemap: false,
  },
  worker: {
    // analysis.worker.ts 用 ESM 引用 core 模块
    format: 'es',
  },
});

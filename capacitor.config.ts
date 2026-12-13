import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cn.genepocket.app',
  appName: 'GenePocket',
  webDir: 'dist',
  // 移动端 WebView 里没有同源服务器，必须允许 Capacitor 注入的桥接资源
  server: {
    androidScheme: 'https',
  },
  android: {
    // 中文长文件名在部分 ROM 上会拖慢首次构建，交给我们自己的命名逻辑处理
    allowMixedContent: false,
  },
  plugins: {
    // 让 fetch 走原生 HTTP：模型服务通常不返回 CORS 头，WebView 直连会报 Failed to fetch
    CapacitorHttp: {
      enabled: true,
    },
    StatusBar: {
      // 内容延伸到状态栏下方，由 useDeviceInsets 负责安全区 padding
      overlaysWebView: true,
      style: 'DARK',
    },
    SystemBars: {
      // css：无论 WebView 版本如何，都把物理安全区写成 --safe-area-inset-*，
      // 供 index.css 的 --gp-safe-* / 横屏左右收边使用。
      insetsHandling: 'css',
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
};

export default config;

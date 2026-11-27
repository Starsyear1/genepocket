// 构建前清理：dist 与 Android 的 Web 资源目录。
// vite.config.ts 里 emptyOutDir=false，且 Capacitor 只拷新文件不删旧文件，
// 带 hash 的 index-*.js 会在 dist 和 android assets 里越积越多，APK 每版都变大。
const fs = require('node:fs');
const path = require('node:path');

const targets = ['dist', path.join('android', 'app', 'src', 'main', 'assets', 'public')];
for (const rel of targets) {
  const target = path.join(__dirname, '..', rel);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log('[clean] removed', target);
  }
}

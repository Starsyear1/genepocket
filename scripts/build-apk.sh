#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# GenePocket APK 构建脚本
#
# 用法（Git Bash / WSL / macOS / Linux）：
#   bash scripts/build-apk.sh              # 发布包（release，需 keystore.properties）
#   bash scripts/build-apk.sh debug        # 调试包
#
# 前置：
#   - Node 20+、npm 10+
#   - JDK 21（Capacitor 8 的 Android 库以 Java 21 编译，JDK 17 会报「无效的源发行版：21」）
#   - Android SDK：platform android-36 + build-tools 36.0.0
#   - 环境变量 JAVA_HOME / ANDROID_HOME（或 android/local.properties 里的 sdk.dir）
#
# 可选环境变量：
#   GRADLE_LOCAL_DIST  本地已下载的 gradle-8.14.3-bin.zip 绝对路径。
#                      在国内网络下 services.gradle.org 常超时，指定它可直接用本地包，
#                      脚本会临时改写 wrapper 并在构建后还原。
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-release}"
cd "$ROOT"

echo "==> [1/5] 安装依赖"
npm ci --no-audit --no-fund 2>/dev/null || npm install --no-audit --no-fund

echo "==> [2/5] 类型检查 + 前端构建"
# vite.config.ts 设了 emptyOutDir:false，这里必须显式清理。
# 多语言三级回退：部分安全软件/沙箱会拦截 node 的递归删除，python shutil 通常不受影响。
python3 -c "import shutil; shutil.rmtree('dist', ignore_errors=True)" 2>/dev/null \
  || python -c "import shutil; shutil.rmtree('dist', ignore_errors=True)" 2>/dev/null \
  || node -e "require('fs').rmSync('dist',{recursive:true,force:true})" 2>/dev/null \
  || rm -rf dist
npm run build

echo "==> [3/5] 同步 Capacitor 资源"
# 只用 copy：sync 会先删除 android/capacitor-cordova-android-plugins 下的原生文件再重建，
# 某些沙箱/杀软会拦截批量删除导致构建中断。新增 Capacitor 插件时才需要手动跑一次
# `npx cap sync android` 更新原生插件注册。
npx cap copy android

echo "==> [4/5] Gradle 构建 ($MODE)"
WRAPPER="$ROOT/android/gradle/wrapper/gradle-wrapper.properties"
BACKUP="$WRAPPER.genepocket.bak"
if [[ -n "${GRADLE_LOCAL_DIST:-}" && -f "${GRADLE_LOCAL_DIST}" ]]; then
  cp "$WRAPPER" "$BACKUP"
  # file: URL 必须是正斜杠且以根路径开头，例如 file\:/D:/tools/gradle-8.14.3-bin.zip
  DIST_PATH="${GRADLE_LOCAL_DIST//\\//}"
  [[ "$DIST_PATH" == /* ]] || DIST_PATH="/$DIST_PATH"
  DIST_URL="file\\:${DIST_PATH}"
  printf 'distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\ndistributionUrl=%s\nnetworkTimeout=60000\nvalidateDistributionUrl=false\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\n' "$DIST_URL" > "$WRAPPER"
  trap 'mv -f "$BACKUP" "$WRAPPER"' EXIT
  echo "    使用本地 Gradle 发行包：$GRADLE_LOCAL_DIST"
fi

if [[ "$MODE" == "debug" ]]; then
  TASK="assembleDebug"
else
  TASK="assembleRelease"
fi

# Windows 上并发过高时 aapt2 守护进程偶发 "Daemon startup failed"，限并发更稳
(cd "$ROOT/android" && ./gradlew "$TASK" --no-daemon --max-workers=2)

echo "==> [5/5] 收集产物"
OUT="$ROOT/android/app/build/outputs/apk/$MODE"
VERSION="$(node -p "require('./package.json').version")"
mkdir -p "$ROOT/release"
APK="$(ls -t "$OUT"/*.apk | head -1)"
cp "$APK" "$ROOT/release/GenePocket-v${VERSION}-${MODE}.apk"
echo "    产物：release/GenePocket-v${VERSION}-${MODE}.apk"
ls -lh "$ROOT/release/GenePocket-v${VERSION}-${MODE}.apk"

/**
 * 横屏（844×390）图谱页外包络实测（验收：环 + 全部标签外包络
 * 落在 chipsBottom+4 ~ panelTop-4 之间）。
 *
 * 用 playwright-core + 本机 Edge 启动无头浏览器，加载 dev server，
 * 通过 store 模块直接导入 sample/pgm1190-stvacp3-cdd3.gb 并切到图谱页，
 * 然后量：图谱 <svg> 内所有元素的外包络 vs chips 行 / 底部控制面板的矩形。
 *
 * 用法：node scripts/measure-map-landscape.mjs [devServerUrl]
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const URL_BASE = process.argv[2] ?? 'http://localhost:5199/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const VIEWPORT = { width: 844, height: 390 };

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });

  // 直接经 store 模块导入示例文档并切到图谱页
  const gb = readFileSync('sample/pgm1190-stvacp3-cdd3.gb', 'utf8');
  await page.evaluate(async (text) => {
    const bytes = new TextEncoder().encode(text);
    const { useDocStore } = await import('/src/store/docStore.ts');
    const outcome = await useDocStore.getState().importBytes(bytes, 'pgm1190-stvacp3-cdd3.gb');
    if (outcome.kind !== 'doc') {
      throw new Error(`import failed: ${outcome.kind}`);
    }
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('map');
  }, gb);

  // 等图谱 svg + chips/面板实测尺寸稳定（ResizeObserver）
  await page.waitForSelector('svg[aria-label="图谱"]', { timeout: 10_000 });
  await page.waitForTimeout(800);

  const data = await page.evaluate(() => {
    const union = (list) => {
      const out = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
      for (const el of list) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) {
          continue;
        }
        out.top = Math.min(out.top, r.top);
        out.bottom = Math.max(out.bottom, r.bottom);
        out.left = Math.min(out.left, r.left);
        out.right = Math.max(out.right, r.right);
      }
      return out;
    };
    const svg = document.querySelector('svg[aria-label="图谱"]');
    if (svg === null) {
      throw new Error('map svg not found');
    }
    const envelope = union([...svg.querySelectorAll('*')]);
    const ring = (() => {
      const circle = svg.querySelector('circle[stroke-width="2.5"]');
      return circle === null ? null : circle.getBoundingClientRect();
    })();
    // chips 行：包含「限制酶」pill 的容器
    const chipButton = [...document.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('限制酶'),
    );
    const chipsRect = chipButton?.parentElement?.getBoundingClientRect() ?? null;
    // 底部控制面板：maxWidth 420px 的内层 Box（sx 经 emotion 注入，取 computedStyle）
    const panelRect =
      [...document.querySelectorAll('div')].find(
        (el) => getComputedStyle(el).maxWidth === '420px',
      )?.getBoundingClientRect() ?? null;
    const svgRect = svg.getBoundingClientRect();
    return {
      envelope,
      ring,
      chips: chipsRect,
      panel: panelRect,
      svgRect,
      enzymeCountText: null,
      labelCount: svg.querySelectorAll('text').length,
    };
  });

  const limitTop = data.chips.bottom + 4;
  const limitBottom = data.panel.top - 4;
  const okTop = data.envelope.top >= limitTop;
  const okBottom = data.envelope.bottom <= limitBottom;
  const pass = okTop && okBottom;

  console.log('viewport 844x390 (landscape)');
  console.log(`chips row      : top=${data.chips.top.toFixed(1)} bottom=${data.chips.bottom.toFixed(1)}`);
  console.log(`panel          : top=${data.panel.top.toFixed(1)} bottom=${data.panel.bottom.toFixed(1)}`);
  console.log(`allowed band   : [${limitTop.toFixed(1)}, ${limitBottom.toFixed(1)}]  (h=${(limitBottom - limitTop).toFixed(1)})`);
  console.log(
    `svg envelope   : top=${data.envelope.top.toFixed(1)} bottom=${data.envelope.bottom.toFixed(1)} left=${data.envelope.left.toFixed(1)} right=${data.envelope.right.toFixed(1)}`,
  );
  if (data.ring !== null) {
    console.log(
      `ring bbox      : top=${data.ring.top.toFixed(1)} bottom=${data.ring.bottom.toFixed(1)} (d=${data.ring.width.toFixed(1)})`,
    );
  }
  console.log(`svg text nodes : ${data.labelCount}`);
  console.log(`margin top     : ${(data.envelope.top - limitTop).toFixed(1)}px (>=0 required)`);
  console.log(`margin bottom  : ${(limitBottom - data.envelope.bottom).toFixed(1)}px (>=0 required)`);
  console.log(pass ? 'PASS ✅' : 'FAIL ❌');
  if (!pass) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}

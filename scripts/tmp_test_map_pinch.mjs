import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
}, gb);
await page.waitForTimeout(1000);
const box = await page.locator('svg[role="img"]').boundingBox();
const cx = box.x + box.width / 2;
const cy = box.y + box.height * 0.45;
const cdp = await context.newCDPSession(page);
const touch = (type, points) =>
  cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i + 1, radiusX: 2, radiusY: 2, force: 1 })),
  });
const transform = () =>
  page.evaluate(() => document.querySelector('svg[role="img"] g')?.getAttribute('transform'));

console.log('init', await transform());
await touch('touchStart', [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }]);
for (let i = 1; i <= 8; i += 1) {
  await touch('touchMove', [{ x: cx - 40 - i * 6, y: cy }, { x: cx + 40 + i * 6, y: cy }]);
  await page.waitForTimeout(30);
}
await touch('touchEnd', []);
await page.waitForTimeout(300);
const zoomed = await transform();
console.log('after pinch', zoomed);

// 单指拖动（放大后）
await touch('touchStart', [{ x: cx, y: cy }]);
for (let i = 1; i <= 8; i += 1) {
  await touch('touchMove', [{ x: cx + i * 6, y: cy + i * 4 }]);
  await page.waitForTimeout(25);
}
await touch('touchEnd', []);
await page.waitForTimeout(300);
console.log('after pan', await transform());

// 双指整体平移（放大后）
await touch('touchStart', [{ x: cx - 40, y: cy }, { x: cx + 40, y: cy }]);
for (let i = 1; i <= 8; i += 1) {
  await touch('touchMove', [{ x: cx - 40 - i * 5, y: cy - i * 3 }, { x: cx + 40 - i * 5, y: cy - i * 3 }]);
  await page.waitForTimeout(25);
}
await touch('touchEnd', []);
await page.waitForTimeout(300);
console.log('after two-finger pan', await transform());
await browser.close();

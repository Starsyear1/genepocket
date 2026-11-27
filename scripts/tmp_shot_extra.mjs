import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const OUT = 'D:/Documents/Trae-CN/temp_20261115_01';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) console.log('ERR', m.text()); });
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setThemeMode('dark');
  useUiStore.getState().setTab('map');
  useUiStore.getState().setMapTopology('circular');
}, gb);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/map_dark.png` });

// 打开酶池多选
await page.getByRole('button', { name: '当前酶池' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/map_pool_popover.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// 打开筛选方案多选
await page.getByRole('button', { name: '筛选方案' }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/map_filter_popover.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// 酶设置浮层（compact 后的筛选方案）
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/enzyme_settings_v3.png` });
await page.keyboard.press('Escape');

// 序列（深色）+ 跨行框选
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('seq');
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/seq_dark.png` });
const box = await page.locator('text=ttggggtgcta').first().boundingBox().catch(() => null);
console.log('seq text box', JSON.stringify(box));
if (box) {
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 120, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
}
const sel = await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  const r = useUiStore.getState().selection.range;
  return r;
});
console.log('selection', JSON.stringify(sel));
await page.screenshot({ path: `${OUT}/seq_selection.png` });
await browser.close();

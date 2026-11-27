import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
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
await page.mouse.move(cx, cy);
await page.mouse.wheel(0, -500);
await page.waitForTimeout(500);
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx - 80, cy - 60, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/map_zoom_pan.png' });
await browser.close();

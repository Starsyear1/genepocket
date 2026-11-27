import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
}, gb);
await page.waitForTimeout(1200);
const badge = async () => (await page.getByRole('button', { name: '切换内切酶位点' }).textContent())?.trim();
console.log('default', await badge());
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(700);
console.log('buttons 全不选', await page.getByRole('button', { name: '全不选', exact: true }).count());
await page.getByRole('button', { name: '全不选', exact: true }).first().click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('after pool none', await badge());

// 回池全选
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(600);
await page.getByRole('button', { name: '全选', exact: true }).first().click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('after pool all', await badge());

// 手动显示开关 → 列表全不选
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(600);
await page.getByRole('switch').first().click();
await page.waitForTimeout(400);
const noneList = page.getByRole('button', { name: '全不选', exact: true }).last();
await noneList.click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('manual none', await badge());
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/manual_none_map.png' });
await browser.close();

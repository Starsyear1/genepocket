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
await page.waitForTimeout(900);
await page.getByRole('button', { name: '当前酶池' }).click();
await page.waitForTimeout(500);
const info = await page.evaluate(() => {
  const papers = [...document.querySelectorAll('.MuiPopover-paper')];
  const p = papers.at(-1);
  const root = p?.parentElement;
  const manual = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('手动显示'));
  const r = p?.getBoundingClientRect();
  return {
    paperCount: papers.length,
    paper: r && { top: r.top, bottom: r.bottom, height: r.height, scrollH: p.scrollHeight, clientH: p.clientHeight, overflowY: getComputedStyle(p).overflowY },
    rootZ: root && getComputedStyle(root).zIndex,
    manualRect: manual && (() => { const x = manual.getBoundingClientRect(); return { top: x.top, bottom: x.bottom }; })(),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/popover_probe.png' });
await browser.close();

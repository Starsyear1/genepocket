import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const URL_BASE = process.argv[2] ?? 'http://127.0.0.1:5199/';
const OUT = process.argv[3] ?? 'D:/Documents/Trae-CN/temp_20261115_01/current_map.png';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
await page.goto(URL_BASE, { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  const outcome = await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  if (outcome.kind !== 'doc') throw new Error(`import failed: ${outcome.kind}`);
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
  useUiStore.getState().setMapTopology('circular');
}, gb);
await page.waitForTimeout(1500);
await page.screenshot({ path: OUT });
console.log('saved', OUT);
await browser.close();

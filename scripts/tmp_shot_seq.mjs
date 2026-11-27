import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const OUT = 'D:/Documents/Trae-CN/temp_20261115_01';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text()); });
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('seq');
}, gb);
await page.waitForTimeout(1000);
await page.screenshot({ path: `${OUT}/seq_normal.png` });
// zoom to max
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setSeqView({ fontSizePx: 30 });
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/seq_zoom30.png` });
// measure a base element and lane boxes
const metrics = await page.evaluate(() => {
  const text = [...document.querySelectorAll('span')].find((el) => el.textContent === 'a' && el.getBoundingClientRect().width > 5);
  const rect = text?.getBoundingClientRect();
  const line = text?.parentElement?.parentElement?.getBoundingClientRect();
  return { text: rect && { w: rect.width, h: rect.height, top: rect.top }, line: line && { w: line.width, h: line.height, top: line.top } };
});
console.log('zoom30 metrics', JSON.stringify(metrics));

// FASTA without annotations → empty tracks collapsed
const fasta = `>plain\n${'ATGC'.repeat(300)}\n`;
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'plain.fasta');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('seq');
  useUiStore.getState().setSeqView({ fontSizePx: 12 });
}, fasta);
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/seq_fasta.png` });
const heights = await page.evaluate(() => {
  const root = document.querySelector('svg[role="img"]')?.parentElement;
  return { hasSvg: root !== undefined, text: document.body.innerText.slice(0, 120) };
});
console.log('fasta', JSON.stringify(heights));
await browser.close();

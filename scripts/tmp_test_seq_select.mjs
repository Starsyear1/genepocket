import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('PAGEERR', String(e)));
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
const box = await page.locator('.gp-no-scrollbar').first().boundingBox();
console.log('scroll box', JSON.stringify(box));
// 横向拖动框选：从第一行中段拖到第三行
await page.mouse.move(box.x + 80, box.y + 40);
await page.mouse.down();
await page.mouse.move(box.x + 280, box.y + 180, { steps: 15 });
await page.mouse.up();
await page.waitForTimeout(500);
let sel = await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  return useUiStore.getState().selection.range;
});
console.log('selection after drag', JSON.stringify(sel));
console.log('selected bases text', await page.evaluate(() => document.body.innerText.slice(0, 300).replace(/\n/g, ' ')));

// 清空选区后跳转坐标
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().clearSelection();
  useUiStore.getState().setHighlight({ start: 3000, end: 3001 }, 'goto');
});
await page.waitForTimeout(700);
const jump = await page.evaluate(async () => {
  const el = document.querySelector('.gp-no-scrollbar');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  return { scrollTop: el?.scrollTop, highlight: useUiStore.getState().highlightRange };
});
console.log('jump', JSON.stringify(jump));

// 最大字号下框选
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setSeqView({ fontSizePx: 30 });
  useUiStore.getState().setHighlight({ start: 0, end: 1 }, 'goto');
});
await page.waitForTimeout(700);
const box2 = await page.locator('.gp-no-scrollbar').first().boundingBox();
await page.mouse.move(box2.x + 60, box2.y + 60);
await page.mouse.down();
await page.mouse.move(box2.x + 250, box2.y + 160, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(500);
sel = await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  return useUiStore.getState().selection.range;
});
console.log('selection at 30px', JSON.stringify(sel));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/seq_select_30.png' });
await browser.close();

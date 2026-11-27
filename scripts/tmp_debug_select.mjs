import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5201/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
(await chooserPromise).setFiles('sample/pGP-EGFP.gb');
await sleep(2000);
const rects = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  return Array.from(scroll.querySelectorAll('span'))
    .filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''))
    .slice(0, 30)
    .map((s) => { const r = s.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
});
const a = rects[2];
const b = rects[15];
await page.mouse.move(a.x + a.w / 2, a.y + a.h / 2);
await page.mouse.down();
await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
await sleep(300);
const mid = await page.evaluate(() => {
  const bubble = Array.from(document.querySelectorAll('div')).find((el) => {
    const s = getComputedStyle(el);
    return s.position === 'fixed' && s.zIndex === '1200';
  });
  const fills = Array.from(document.querySelectorAll('div')).filter((el) => {
    const s = getComputedStyle(el);
    return s.position === 'absolute' && s.zIndex === '0' && s.backgroundColor === 'rgb(246, 201, 138)';
  }).length;
  return { bubble: bubble?.textContent ?? '', fills };
});
console.log('MID', JSON.stringify(mid));
await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2, { steps: 8 });
await sleep(300);
const mid2 = await page.evaluate(() => {
  const bubble = Array.from(document.querySelectorAll('div')).find((el) => {
    const s = getComputedStyle(el);
    return s.position === 'fixed' && s.zIndex === '1200';
  });
  return { bubble: bubble?.textContent ?? '' };
});
console.log('MID2', JSON.stringify(mid2));
await page.mouse.up();
await sleep(300);
await browser.close();

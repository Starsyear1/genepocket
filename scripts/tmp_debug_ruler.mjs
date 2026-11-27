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
await sleep(2200);
const info = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  const ticks = Array.from(scroll.querySelectorAll('div')).filter((el) => {
    const s = getComputedStyle(el);
    const p = el.parentElement;
    return s.position === 'absolute' && parseFloat(s.width) <= 1.5 && parseFloat(s.height) >= 6 && parseFloat(s.height) <= 12 && p && Math.abs(p.getBoundingClientRect().height - 28) < 1.5;
  });
  const out = [];
  for (const t of ticks) {
    const content = t.parentElement.parentElement;
    const bases = Array.from(content.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
    if (!bases.length) continue;
    const x = t.getBoundingClientRect().x + 0.5;
    const centers = bases.map((s) => { const r = s.getBoundingClientRect(); return r.x + r.width / 2; });
    const nearest = Math.min(...centers.map((c) => Math.abs(c - x)));
    if (nearest > 1.2) out.push({ x, nearest, h: getComputedStyle(t).height, parentH: t.parentElement.getBoundingClientRect().height, bg: getComputedStyle(t).backgroundColor, op: getComputedStyle(t).opacity });
  }
  return out;
});
console.log(JSON.stringify(info, null, 1));
await browser.close();

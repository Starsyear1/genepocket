import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('PAGEERR', String(e)));
await page.goto('http://127.0.0.1:5200/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await page.waitForTimeout(1500);

// 拖选一段
const geo = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  const spans = Array.from(scroll.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
  const row = spans.slice(0, 20).map((s) => {
    const r = s.getBoundingClientRect();
    return { ch: s.textContent, x: r.x, y: r.y, w: r.width, h: r.height };
  });
  return row;
});
await page.mouse.move(geo[5].x + geo[5].w / 2, geo[5].y + geo[5].h / 2);
await page.mouse.down();
await page.mouse.move(geo[15].x + geo[15].w / 2, geo[15].y + geo[15].h / 2, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(600);
console.log('bubble:', await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('div')).find((d) => d.textContent?.includes('bp') && d.textContent?.includes('GC'));
  return el?.textContent?.slice(0, 80);
}));

// 打开右上角 ⋮
await page.locator('button[aria-label="more"]').click();
await page.waitForTimeout(500);
console.log('menu:', (await page.evaluate(() => document.body.innerText)).slice(0, 200).replace(/\n/g, ' '));
await page.getByText('添加标注', { exact: true }).last().click();
await page.waitForTimeout(800);
const vals = await page.evaluate(() => {
  const inputs = Array.from(document.querySelectorAll('input'));
  return inputs.map((i) => ({ label: i.getAttribute('aria-label'), value: i.value, placeholder: i.placeholder }));
});
console.log('editor inputs:', JSON.stringify(vals.slice(0, 8)));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r7_probe_editor.png' });
await browser.close();

import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 377, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('http://127.0.0.1:5201/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
(await chooserPromise).setFiles('sample/pGP-EGFP.gb');
await sleep(2000);

const baseRects = (n = 20) => page.evaluate((limit) => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  return Array.from(scroll.querySelectorAll('span'))
    .filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''))
    .slice(0, limit)
    .map((s) => { const r = s.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
}, n);
const bubble = () => page.evaluate(() => {
  for (const el of document.querySelectorAll('div')) {
    const s = getComputedStyle(el);
    if (s.position === 'fixed' && s.zIndex === '1200') return el.textContent ?? '';
  }
  return '';
});
const caret = () => page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  return Array.from(scroll.querySelectorAll('div')).filter((el) => {
    const s = getComputedStyle(el);
    return s.position === 'absolute' && parseFloat(s.width) === 2 && s.backgroundColor === 'rgb(47, 111, 237)' && parseFloat(s.height) >= 12;
  }).length;
});

// 1) 轻点：光标出现、无选区
const r = await baseRects(20);
await page.mouse.click(r[4].x + r[4].w / 2, r[4].y + r[4].h / 2);
await sleep(400);
console.log('TAP', JSON.stringify({ bubble: await bubble(), caret: await caret() }));

// 2) 拖动中实时选区
await page.mouse.move(r[2].x + r[2].w / 2, r[2].y + r[2].h / 2);
await page.mouse.down();
await page.mouse.move(r[12].x + r[12].w / 2, r[12].y + r[12].h / 2, { steps: 8 });
await sleep(300);
console.log('DRAG_MID', JSON.stringify({ bubble: await bubble(), caret: await caret() }));
await page.mouse.up();
await sleep(300);

// 3) 跳到 CDS 区域（点击概览轨 20% 处）
const track = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('div')).find((node) => {
    const s = getComputedStyle(node);
    return s.position === 'sticky' && s.zIndex === '6' && s.touchAction === 'none';
  });
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
if (track !== null) {
  await page.mouse.click(track.x + track.w * 0.16, track.y + track.h / 2);
  await sleep(900);
}
console.log('TRACK', JSON.stringify(track));

// 4) AA chip 宽度：完整=3*charW，跨行残段<3*charW
const chips = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  const bases = Array.from(scroll.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
  const cw = bases[0]?.getBoundingClientRect().width ?? 0;
  const aa = Array.from(scroll.querySelectorAll('span[role="button"]'))
    .filter((el) => {
      const s = getComputedStyle(el);
      return parseFloat(s.height) === 18 && parseFloat(s.fontSize) === 12;
    })
    .map((el) => {
      const rr = el.getBoundingClientRect();
      return { w: Number(rr.width.toFixed(1)), text: el.textContent };
    });
  return { cw, total: aa.length, partial: aa.filter((x) => x.w < cw * 2.6).slice(0, 10) };
});
console.log('CHIPS', JSON.stringify(chips));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r13_aa_split.png' });
console.log('ERRORS', errors.slice(0, 3));
await browser.close();

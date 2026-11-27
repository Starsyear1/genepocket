/**
 * 调试：刻度/酶字号/切口虚线/酶行选择器。
 */
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const URL = 'http://127.0.0.1:5201/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
await page.goto(URL, { waitUntil: 'networkidle' });

const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await sleep(2500);

// 刻度：按父容器高度 28 找
console.log('RULER', JSON.stringify(await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  const bases = Array.from(scroll.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
  const b0 = bases[0].getBoundingClientRect();
  const cw = b0.width;
  const ticks = Array.from(scroll.querySelectorAll('div')).filter((el) => {
    const s = getComputedStyle(el);
    const parent = el.parentElement;
    return s.position === 'absolute' && parseFloat(s.width) <= 1.2 && parseFloat(s.height) >= 6 && parseFloat(s.height) <= 12 && parent !== null && Math.abs(parent.getBoundingClientRect().height - 28) < 1.5;
  });
  const xs = ticks.slice(0, 6).map((el) => el.getBoundingClientRect().x);
  return { cw, base0: b0.x, baseCenter: b0.x + cw / 2, ticks: ticks.length, xs };
})));

// 酶字号
console.log('FONT', JSON.stringify(await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  const base = Array.from(scroll.querySelectorAll('span')).find((s) => /^[acgtn]$/.test(s.textContent ?? ''));
  const roleSpans = Array.from(scroll.querySelectorAll('span[role="button"]'));
  return {
    baseFont: base === undefined ? 0 : getComputedStyle(base).fontSize,
    roleCount: roleSpans.length,
    roleTexts: roleSpans.slice(0, 5).map((el) => el.textContent),
    roleFonts: roleSpans.slice(0, 5).map((el) => getComputedStyle(el).fontSize),
    roleColors: roleSpans.slice(0, 5).map((el) => getComputedStyle(el).color),
  };
})));

// 点酶 → 切口虚线
const label = page.locator('.gp-no-scrollbar span[role="button"]').first();
await label.click({ force: true });
await sleep(900);
console.log('DASH', JSON.stringify(await page.evaluate(() => {
  const all = [];
  for (const el of document.querySelectorAll('div')) {
    const s = getComputedStyle(el);
    if (s.borderLeftStyle === 'dashed') {
      all.push({ w: s.width, bl: s.borderLeftWidth, color: s.borderLeftColor, h: s.height, cls: el.className.toString().slice(0, 40) });
    }
  }
  return all;
})));
console.log('OVERLAYS', await page.evaluate(() => document.querySelectorAll('[data-gp-overlay="true"]').length));

// 酶切分析行
await page.mouse.click(195, 100);
await sleep(400);
await page.getByText('分析', { exact: true }).last().click();
await sleep(600);
await page.getByText('酶切分析', { exact: true }).first().click();
await sleep(1200);
console.log('ROWS', JSON.stringify(await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('button')) {
    const text = (el.textContent ?? '').trim().slice(0, 30);
    if (/^(EcoRI|BamHI|HindIII|BseMI)/.test(text)) out.push(text);
  }
  return out.slice(0, 8);
})));

await browser.close();

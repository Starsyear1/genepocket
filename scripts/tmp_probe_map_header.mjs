import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5200/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await page.waitForTimeout(1500);
await page.getByText('图谱', { exact: true }).last().click();
await page.waitForTimeout(1200);
const html = await page.evaluate(() => {
  const header = document.querySelector('header');
  return header ? header.outerHTML : 'NO HEADER';
});
console.log(html.slice(0, 2000));
console.log('buttons:', await page.locator('header button').count());
await browser.close();

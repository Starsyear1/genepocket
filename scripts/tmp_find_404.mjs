import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on('response', (r) => { if (r.status() === 404) console.log('404', r.url()); });
page.on('requestfailed', (r) => console.log('FAILED', r.url(), r.failure()?.errorText));
await page.goto('http://127.0.0.1:5200/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
await browser.close();

import { chromium } from 'playwright-core';
const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5200/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByRole('button', { name: /导入文件/ }).first().click();
(await chooserPromise).setFiles('sample/pGP-EGFP.gb');
await page.waitForTimeout(1500);
await page.getByText('图谱', { exact: true }).last().click();
await page.waitForTimeout(800);
const badge = async () => (await page.getByRole('button', { name: '切换内切酶位点' }).textContent())?.trim();
console.log('default badge', await badge());
// 打开酶设置
await page.getByText('限制酶', { exact: true }).first().click();
await page.waitForTimeout(800);
console.log('overlay?', (await page.evaluate(() => document.body.innerText)).includes('酶切显示设置'));
// 打开手动显示开关
await page.getByLabel('手动显示').click();
await page.waitForTimeout(400);
// 列表全不选（最后一组按钮的最后一个）
await page.getByRole('button', { name: '全不选', exact: true }).last().click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('manual none badge', await badge());
// 再开，搜索 EcoRI，勾选
await page.getByText('限制酶', { exact: true }).first().click();
await page.waitForTimeout(600);
await page.getByPlaceholder(/搜索酶名/).fill('EcoRI');
await page.waitForTimeout(400);
const rows = await page.getByText('EcoRI', { exact: true }).count();
console.log('EcoRI rows', rows);
await page.getByText('EcoRI', { exact: true }).last().click();
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('manual EcoRI badge', await badge());
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/manual_ecori.png' });
await browser.close();

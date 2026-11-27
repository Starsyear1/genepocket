/**
 * 第五轮验收：供应商规格合并、REBASE 链接、愚公数据与 PDF、无 GenePad 文案。
 */
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const URL = 'http://127.0.0.1:5200/';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(URL, { waitUntil: 'networkidle' });

const body = () => page.evaluate(() => document.body.innerText);
const overlay = () => page.locator('[data-gp-overlay="true"]').last();

// 导入样例（提供酶位点上下文）
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await sleep(1500);

// 设置 → 酶库数据管理
await page.getByText('设置', { exact: true }).last().click();
await sleep(700);
await page.getByText('酶库数据管理', { exact: true }).first().click();
await sleep(800);
const managerText = await body();
check('管理页不再出现 GenePad 字样', !managerText.includes('GenePad'), managerText.replace(/\n/g, ' ').slice(0, 120));
check('管理页提示含愚公生物', managerText.includes('愚公生物'));

await page.getByPlaceholder(/搜索酶名/).fill('EcoRI');
await sleep(400);
await page.getByText('EcoRI', { exact: true }).first().click();
await sleep(600);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r10_manager_ecori.png' });
await page.getByText('查看酶详情', { exact: true }).click();
await sleep(1000);

const detail = await overlay().innerText();
check('酶详情含 4 家供应商', ['NEB', 'Thermo', 'Takara', '愚公'].every((x) => detail.includes(x)), detail.replace(/\n/g, ' ').slice(0, 140));
check('EcoRI 的 NEB 常规/HF 分组', detail.includes('常规'), detail.replace(/\n/g, ' ').slice(0, 120));
check('REBASE 链接存在', detail.includes('rebase.neb.com/rebase/enz/EcoRI.html'), detail.replace(/\n/g, ' ').slice(0, 160));

// 规格与价格：同形态多个货号合并（EcoRI NEB 有多个 R0101 规格）
const catalogRows = await overlay().evaluate((el) => {
  const text = el.innerText;
  return (text.match(/R0101[A-Z]?/g) ?? []).length;
});
check('同形态不同规格合并到规格与价格（≥2 个货号）', catalogRows >= 2, `rows=${catalogRows}`);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r10_ecori_detail.png' });

// 切到愚公生物
await page.getByText('愚公', { exact: true }).last().click();
await sleep(600);
const yugongText = await overlay().innerText();
check('愚公生物有产品数据', yugongText.includes('LightNing') || /EG\d+/.test(yugongText), yugongText.replace(/\n/g, ' ').slice(0, 160));
check('愚公生物产品页 URL', yugongText.includes('best-enzymes.com'));
check('愚公生物说明书 PDF 下载按钮', yugongText.includes('下载说明书'), yugongText.replace(/\n/g, ' ').slice(0, 160));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r10_yugong_detail.png' });

check('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

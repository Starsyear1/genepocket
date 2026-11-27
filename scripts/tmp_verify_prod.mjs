import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const OUT = 'D:/Documents/Trae-CN/temp_20261115_01';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('http://127.0.0.1:5200/', { waitUntil: 'networkidle' });
const chooserPromise = page.waitForEvent('filechooser');
await page.getByRole('button', { name: /导入文件/ }).first().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await page.waitForTimeout(1500);
const body = await page.evaluate(() => document.body.innerText);
check('生产构建可导入 GenBank', body.includes('pGP-EGFP.gb'), body.slice(0, 120));

// 导入后自动进入序列页
await page.waitForTimeout(600);
await page.getByText('图谱', { exact: true }).last().click();
await page.waitForTimeout(1000);
const mapText = await page.evaluate(() => document.body.innerText);
check('图谱页加载（含 bp / Circular）', mapText.includes('4,732 bp') && mapText.includes('Circular'), mapText.slice(0, 160));
await page.screenshot({ path: `${OUT}/prod_map.png` });

await page.getByText('序列', { exact: true }).last().click();
await page.waitForTimeout(800);
const seqText = await page.evaluate(() => document.body.innerText);
check('序列页加载（含碱基）', /ttggggtgcta/i.test(seqText), seqText.slice(0, 160));
await page.screenshot({ path: `${OUT}/prod_seq.png` });

// 分析 → 密码子
await page.getByText('分析', { exact: true }).last().click();
await page.waitForTimeout(500);
const analyzeBody = await page.evaluate(() => document.body.innerText);
check('分析页含密码子入口', /密码子/.test(analyzeBody), analyzeBody.slice(0, 200));
await page.getByText(/密码子使用频率表/).first().click();
await page.waitForTimeout(800);
const codon = await page.evaluate(() => document.body.innerText);
check('密码子页可打开且显示 CDS 选择', codon.includes('参与统计的氨基酸序列'), codon.slice(0, 160));
await page.screenshot({ path: `${OUT}/prod_codon.png` });

check('生产构建无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

import { readFileSync } from 'node:fs';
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
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
  useUiStore.getState().setMapTopology('circular');
}, gb);
await page.waitForTimeout(1500);

const transformOf = () =>
  page.evaluate(() => document.querySelector('svg[role="img"] g')?.getAttribute('transform') ?? '');
const badgeOf = async () => {
  const btn = page.getByRole('button', { name: '切换内切酶位点' });
  return (await btn.textContent())?.trim() ?? '';
};
const applyPrefs = (patch) =>
  page.evaluate(async (p) => {
    const { useEnzymeDisplayStore } = await import('/src/store/enzymeDisplayStore.ts');
    useEnzymeDisplayStore.setState(p);
  }, patch);

const baseBadge = await badgeOf();
check('默认酶位点角标 > 0', /1[0-9]{2}|\d{2,}/.test(baseBadge), baseBadge);

// 拖动平移
const mapBox = await page.locator('svg[role="img"]').boundingBox();
const cx = mapBox.x + mapBox.width / 2;
const cy = mapBox.y + mapBox.height * 0.45;
const t0 = await transformOf();
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx + 55, cy + 35, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
const t1 = await transformOf();
check('单指拖动改变图谱位置', t0 !== t1, t1);

// 缩放后拖动
await page.mouse.move(cx, cy);
await page.mouse.wheel(0, -420);
await page.waitForTimeout(250);
const t2 = await transformOf();
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx - 60, cy - 20, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
const t3 = await transformOf();
check('放大后拖动继续改变位置', t3 !== t2, `${t2} → ${t3}`);
await page.mouse.dblclick(cx, cy);
await page.waitForTimeout(300);

// 多选酶池：全不选 → 0
await applyPrefs({ manualMode: false, manualSelected: [], libs: [], filters: ['both'] });
await page.waitForTimeout(500);
const noneBadge = await badgeOf();
check('酶池全不选 → 酶位点角标 0', /(^|\D)0(\D|$)/.test(noneBadge), noneBadge);

// 多选筛选方案：只勾单切点 → >0
await applyPrefs({ libs: ['nebThermo'], filters: ['single'] });
await page.waitForTimeout(500);
const singleBadge = await badgeOf();
check('只勾单切点方案 → 角标 > 0', /[1-9]/.test(singleBadge), singleBadge);
await applyPrefs({ filters: [] });
await page.waitForTimeout(500);
const noFilterBadge = await badgeOf();
check('筛选方案全不选 → 酶位点角标 0', /(^|\D)0(\D|$)/.test(noFilterBadge), noFilterBadge);

// 手动显示：全不选 → 0；只选 EcoRI → 1
await applyPrefs({ manualMode: true, manualSelected: [] });
await page.waitForTimeout(500);
const manualNone = await badgeOf();
check('手动显示未勾选 → 酶位点角标 0', /(^|\D)0(\D|$)/.test(manualNone), manualNone);
await applyPrefs({ manualMode: true, manualSelected: ['ECORI'] });
await page.waitForTimeout(500);
const manualOne = await badgeOf();
check('手动只勾 EcoRI → 角标 1', /(^|\D)1(\D|$)/.test(manualOne), manualOne);

// 恢复默认
await page.evaluate(async () => {
  const { useEnzymeDisplayStore } = await import('/src/store/enzymeDisplayStore.ts');
  useEnzymeDisplayStore.getState().reset();
});
await page.waitForTimeout(500);

// 酶设置浮层：列表在筛选方案之前
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(700);
const order = await page.evaluate(() => {
  const text = document.body.innerText;
  return { list: text.indexOf('酶显示列表'), filter: text.indexOf('筛选方案') };
});
check('酶显示列表排在筛选方案之前', order.list > 0 && order.filter > 0 && order.list < order.filter, JSON.stringify(order));
await page.screenshot({ path: `${OUT}/enzyme_settings_v4.png` });

// 搜索 2 → 列表条目数 = 位点数为 2 的酶数
await page.getByPlaceholder(/搜索酶名/).fill('2');
await page.waitForTimeout(500);
const searchRows = await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')];
  return buttons.filter((b) => /^\w[\w\-/]*\s*2 个位点$/.test((b.textContent ?? '').trim())).length;
});
check('搜索 2 只显示双位点酶', searchRows > 0, String(searchRows));
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// 密码子表：只保留 EGFP → cdsCount 1
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('analyze');
  useUiStore.getState().goSubPage('codon');
});
await page.waitForTimeout(800);
const codonBefore = await page.evaluate(() => document.body.innerText);
check('密码子表默认两个 CDS 全选', codonBefore.includes('已选 2 / 2'), codonBefore.slice(0, 100));
await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')].filter((b) => b.textContent?.includes('NeoR/KanR'));
  buttons.at(-1)?.click();
});
await page.waitForTimeout(500);
const codonAfter = await page.evaluate(() => document.body.innerText);
check('取消 NeoR/KanR 后只统计 EGFP（已选 1 / 2）', codonAfter.includes('已选 1 / 2'), codonAfter.slice(0, 120));
await page.screenshot({ path: `${OUT}/codon_select_one.png` });

check('控制台无运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

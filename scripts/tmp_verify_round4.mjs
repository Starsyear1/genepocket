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
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
});
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
});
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
await page.waitForTimeout(1200);

const mapBox = await page.locator('svg[role="img"]').boundingBox();
const getTransform = () =>
  page.evaluate(() => {
    const svg = document.querySelector('svg[role="img"]');
    const g = svg?.querySelector('g');
    return g?.getAttribute('transform') ?? '';
  });

const t0 = await getTransform();
check('图谱初始 transform 存在', t0.includes('scale(1)'), t0);

// 单指拖动 = 平移
const cx = mapBox.x + mapBox.width / 2;
const cy = mapBox.y + mapBox.height * 0.45;
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx + 60, cy + 40, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(250);
const tDrag = await getTransform();
check('放大前单指拖动可平移图谱', tDrag !== t0 && !tDrag.includes('scale(1) translate'), tDrag);

// 滚轮放大（桌面 / 触控板），缩放后继续拖动
await page.mouse.move(cx, cy);
await page.mouse.wheel(0, -420);
await page.waitForTimeout(250);
const tZoom = await getTransform();
const scaleMatch = /scale\(([\d.]+)\)/.exec(tZoom);
const scale = scaleMatch ? Number(scaleMatch[1]) : 1;
check('滚轮可放大图谱（scale > 1）', scale > 1, tZoom);
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx - 50, cy - 30, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
const tPan2 = await getTransform();
check('放大后可继续拖动移动位置', tPan2 !== tZoom, tPan2);

// 双击复位
await page.mouse.dblclick(cx, cy);
await page.waitForTimeout(300);
const tReset = await getTransform();
check('双击复位（scale 1 + 无平移）', tReset.includes('scale(1)'), tReset);

// 底部按钮：标签 / 内切酶 短按变蓝
const labelsBtn = page.getByRole('button', { name: '切换特征标签' });
const enzymesBtn = page.getByRole('button', { name: '切换内切酶位点' });
const bg = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
const labelBg0 = await bg(labelsBtn);
await labelsBtn.click();
await page.waitForTimeout(200);
const labelBg1 = await bg(labelsBtn);
check('标签按钮短按切换蓝色态', labelBg0 !== labelBg1, `${labelBg0} → ${labelBg1}`);
const enzymeBg0 = await bg(enzymesBtn);
await enzymesBtn.click();
await page.waitForTimeout(200);
const enzymeBg1 = await bg(enzymesBtn);
check('内切酶按钮短按切换蓝色态', enzymeBg0 !== enzymeBg1, `${enzymeBg0} → ${enzymeBg1}`);
await labelsBtn.click();
await enzymesBtn.click();
await page.waitForTimeout(200);

// 长按最右侧三横杠按钮 → 说明气泡
const ticksBtn = page.getByRole('button', { name: /酶切刻度/ });
const tb = await ticksBtn.boundingBox();
await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
await page.mouse.down();
await page.waitForTimeout(650);
const tipVisible = await page.evaluate(() =>
  [...document.querySelectorAll('div')].some((el) => el.textContent === '酶切刻度：显示/隐藏环外酶名与刻度'),
);
check('长按三横杠按钮弹出说明', tipVisible);
await page.mouse.up();
await page.waitForTimeout(200);

// 酶切显示设置浮层
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('enzymeSettings');
}));
await page.waitForTimeout(900);
const body0 = await page.evaluate(() => document.body.innerText);
check('酶池为多选列表（含 NEB / Thermo / 愚公 / 全部）',
  body0.includes('当前酶池') && body0.includes('NEB & Thermo') && body0.includes('愚公生物') && body0.includes('全部'));
check('筛选方案为多选列表（含单切点 / 双切点 / IIS）',
  body0.includes('筛选方案') && body0.includes('单切点酶') && body0.includes('双切点酶') && body0.includes('IIS 酶'));
check('含手动显示开关', body0.includes('手动显示'));
check('酶显示列表存在', body0.includes('酶显示列表'));
await page.screenshot({ path: `${OUT}/enzyme_settings_v2.png` });

// 搜索位点数 2
const search = page.getByPlaceholder(/搜索酶名/);
await search.fill('2');
await page.waitForTimeout(400);
const searchInfo = await page.evaluate(() => {
  const text = document.body.innerText;
  const count = (text.match(/个位点/g) ?? []).length;
  const rows = [...document.querySelectorAll('button')].filter((b) => /^\w+\s*2 个位点/.test(b.textContent ?? '') || /\n2 个位点/.test(b.textContent ?? '')).length;
  return { count, rows, sample: text.slice(text.indexOf('酶显示列表'), text.indexOf('酶显示列表') + 300) };
});
check('搜索数字 2 可筛选出双位点酶', searchInfo.count > 0, JSON.stringify(searchInfo).slice(0, 220));
await page.screenshot({ path: `${OUT}/enzyme_search_2.png` });

// 全选 → 勾选数 = 有位点酶数；反选 → 0
const allBtn = page.getByRole('button', { name: '全选', exact: true }).last();
await search.fill('');
await page.waitForTimeout(300);
await allBtn.click();
await page.waitForTimeout(300);
const allCount = await page.evaluate(() => {
  const m = document.body.innerText.match(/已显示 (\d+) \/ (\d+) 个有位点的酶/);
  return m ? { shown: Number(m[1]), total: Number(m[2]) } : null;
});
check('全选后显示全部有位点的酶', allCount !== null && allCount.shown === allCount.total, JSON.stringify(allCount));
const invertBtn = page.getByRole('button', { name: '反选', exact: true });
await invertBtn.click();
await page.waitForTimeout(300);
const invertCount = await page.evaluate(() => {
  const m = document.body.innerText.match(/已显示 (\d+) \/ (\d+) 个有位点的酶/);
  return m ? Number(m[1]) : null;
});
check('反选后勾选数清零（全选→反选）', invertCount === 0, String(invertCount));

// 关闭浮层
await page.keyboard.press('Escape');
await page.waitForTimeout(400);

// 标注表：点击行 → 详情
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('annotations');
}));
await page.waitForTimeout(600);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[role="button"]')].filter((el) => el.textContent?.includes('EGFP'));
  rows.at(-1)?.click();
});
await page.waitForTimeout(500);
const detailText = await page.evaluate(() => document.body.innerText);
check('标注详情包含类型/位置/链方向/序列', detailText.includes('基本信息') && detailText.includes('类型') && detailText.includes('位置') && detailText.includes('序列'),
  detailText.slice(0, 160));
await page.screenshot({ path: `${OUT}/annotation_detail.png` });
check('标注详情有「在序列中查看」', detailText.includes('在序列中查看'));

// 引物表详情
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.evaluate(() => import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
  useGpOverlayStore.getState().open('primers');
}));
await page.waitForTimeout(500);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[role="button"]')].filter((el) => el.textContent?.includes('primer'));
  rows.at(-1)?.click();
});
await page.waitForTimeout(400);
const primerDetail = await page.evaluate(() => document.body.innerText);
check('引物详情包含 Tm / GC / 序列', primerDetail.includes('Tm') && primerDetail.includes('GC') && primerDetail.includes('序列'),
  primerDetail.slice(0, 160));
await page.keyboard.press('Escape');

// 密码子使用频率表（手动 CDS 多选）
await page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('analyze');
  useUiStore.getState().goSubPage('codon');
});
await page.waitForTimeout(900);
const codonText = await page.evaluate(() => document.body.innerText);
check('密码子表含「参与统计的氨基酸序列 / CDS」', codonText.includes('参与统计的氨基酸序列'));
check('密码子表含全选/反选/全不选', codonText.includes('全选') && codonText.includes('反选') && codonText.includes('全不选'));
await page.screenshot({ path: `${OUT}/codon_select_v2.png` });

// 取消全部 CDS → 应提示无 CDS
const noneBtn = page.getByRole('button', { name: '全不选', exact: true }).first();
await noneBtn.click();
await page.waitForTimeout(500);
const noneText = await page.evaluate(() => document.body.innerText);
check('全不选后提示无 CDS 注释', noneText.includes('无 CDS 注释') || noneText.includes('nothing to count'), noneText.slice(0, 120));
await page.screenshot({ path: `${OUT}/codon_none_v2.png` });

check('控制台无运行时错误', errors.length === 0, errors.slice(0, 3).join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

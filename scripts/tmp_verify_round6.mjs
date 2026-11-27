/**
 * 第二轮需求验收（生产构建 5200）。
 * 覆盖：文件管理器（+ 菜单/新建/搜索/位置/复制粘贴/重命名/删除）、设置页、酶库数据管理、
 *      ORF 配置与序列 ORF 轨道、序列框选对齐、图谱右上角无 ⋮。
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
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
});
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(URL, { waitUntil: 'networkidle' });
await sleep(600);

const body = async () => page.evaluate(() => document.body.innerText);
const countOrfBars = () =>
  page.evaluate(() => document.querySelectorAll('[title$=" aa"]').length);

// ---------- 0. Tab 改名 ----------
const initial = await body();
check('底部 Tab 显示「设置」且无「更多」', initial.includes('设置') && !initial.includes('更多'), initial.replace(/\n/g, ' ').slice(0, 80));

// ---------- 1. 设置页 ----------
await page.getByText('设置', { exact: true }).last().click();
await sleep(700);
const settingsText = await body();
check('设置页显示版本 1.0.5', settingsText.includes('1.0.5'), settingsText.replace(/\n/g, ' ').slice(0, 100));
check('设置页无「酶库范围」「数据源 URL」', !settingsText.includes('酶库范围') && !settingsText.includes('数据源 URL'));
check('设置页有「酶库数据管理」', settingsText.includes('酶库数据管理'));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_settings.png' });

await page.getByText('酶库数据管理', { exact: true }).first().click();
await sleep(800);
const mgrText = await body();
check('酶库数据管理列出 EcoRI', mgrText.includes('EcoRI'));
check('酶库数据管理提示已排除 Takara', mgrText.includes('排除 Takara') || mgrText.includes('Takara'));
await page.getByText('EcoRI', { exact: true }).first().click();
await sleep(500);
const ecoText = await body();
check(
  'EcoRI 供应商为 NEB/Thermo/愚公生物',
  ecoText.includes('NEB') && ecoText.includes('Thermo') && ecoText.includes('愚公生物'),
);
const ecoUrl = await page.evaluate(() => {
  const input = Array.from(document.querySelectorAll('input')).find((el) => el.value.includes('http'));
  return input ? input.value : '';
});
check('EcoRI 供应商 URL 为内置可编辑', /neb\.(com|cn)/.test(ecoUrl), ecoUrl);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_enzyme_data.png' });
check('酶详情含「读取本页」', ecoText.includes('读取本页'));
await page.keyboard.press('Escape');
await sleep(400);

// ---------- 2. 文件页：+ 菜单 / 新建文件夹 / 新建序列 ----------
await page.getByText('文件', { exact: true }).last().click();
await sleep(700);
const filesText = await body();
check('文件页底部不再有导入大按钮（保留格式提示）', !/^导入文件$/m.test(filesText) && filesText.includes('支持 .gb'), filesText.replace(/\n/g, ' ').slice(0, 120));

await page.getByLabel('新建').click();
await sleep(500);
const addText = await body();
check(
  '+ 菜单含三项：新建序列 / 导入序列 / 新建文件夹',
  addText.includes('新建序列') && addText.includes('导入序列') && addText.includes('新建文件夹'),
);
await page.getByText('新建文件夹', { exact: true }).last().click();
await sleep(500);
await page.getByLabel('文件夹名称').fill('测试文件夹');
await page.getByText('创建', { exact: true }).click();
await sleep(600);
check('新建文件夹成功', (await body()).includes('测试文件夹'));

await page.getByText('测试文件夹', { exact: true }).first().click();
await sleep(500);
await page.getByLabel('新建').click();
await sleep(300);
await page.getByText('新建序列', { exact: true }).last().click();
await sleep(500);
await page.getByLabel('序列名称').fill('测试序列');
await page.getByLabel('DNA 序列').fill('ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG');
await page.getByText('创建序列', { exact: true }).click();
await sleep(1200);
check('新建序列后进入序列页并显示碱基', /atggccattgta/i.test(await body()));

await page.getByText('文件', { exact: true }).last().click();
await sleep(700);
check('文件页显示新建的测试序列', (await body()).includes('测试序列'));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_files.png' });

// ---------- 3. ⋮ 位置信息 + 复制 / 粘贴 / 重命名 / 删除 ----------
await page.getByLabel('file actions').first().click();
await sleep(600);
const actionText = await body();
check(
  '⋮ 显示 GenePocket 真实路径',
  actionText.includes('文件真实位置') && actionText.includes('/storage/emulated/0/GenePocket'),
  actionText.replace(/\n/g, ' ').slice(0, 140),
);
await page.getByText('复制', { exact: true }).last().click();
await sleep(500);
check('复制后出现剪贴板条', (await body()).includes('已复制：测试序列'));

await page.getByText('根目录', { exact: true }).first().click();
await sleep(500);
await page.getByText('粘贴到此', { exact: true }).click();
await sleep(900);
const pasted = await body();
check('粘贴生成副本文件', pasted.includes('测试序列-副本'), pasted.replace(/\n/g, ' ').slice(0, 120));

// 重命名副本
const copyRow = page.locator('div[role="button"]', { hasText: '测试序列-副本' }).first();
await copyRow.getByLabel('file actions').click();
await sleep(500);
await page.getByText('重命名', { exact: true }).last().click();
await sleep(500);
const renameInput = page.locator('input').filter({ hasNot: page.locator('[type="file"]') }).last();
await renameInput.fill('副本已改名');
await page.getByText('保存', { exact: true }).last().click();
await sleep(700);
check('重命名生效', (await body()).includes('副本已改名'));

// 删除副本
const renamedRow = page.locator('div[role="button"]', { hasText: '副本已改名' }).first();
await renamedRow.getByLabel('file actions').click();
await sleep(500);
await page.getByText('删除', { exact: true }).last().click();
await sleep(500);
await page.getByRole('button', { name: '删除' }).last().click();
await sleep(900);
check('删除后副本消失', !(await body()).includes('副本已改名'));

// 搜索
await page.getByLabel('搜索').click();
await sleep(400);
await page.getByLabel('搜索').last().fill('测试');
await sleep(500);
const searchText = await body();
check('搜索可命中文件', searchText.includes('测试序列'), searchText.replace(/\n/g, ' ').slice(0, 100));
await page.getByLabel('搜索').first().click();
await sleep(300);

// ---------- 4. 导入样例（+ → 导入序列） ----------
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await sleep(300);
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await sleep(1500);
check('通过 + → 导入序列 可导入 GenBank', (await body()).includes('pGP-EGFP.gb'));

// ---------- 5. 图谱：右上角无 ⋮ ----------
await sleep(500);
await page.getByText('图谱', { exact: true }).last().click();
await sleep(1200);
const mapText = await body();
check('图谱正常显示 bp / Circular', mapText.includes('4,732 bp') && mapText.includes('Circular'), mapText.replace(/\n/g, ' ').slice(0, 100));
const moreButtons = await page.locator('button[aria-label="更多"], button[aria-label="More"]').count();
check('图谱右上角三个点已移除', moreButtons === 0, `count=${moreButtons}`);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_map.png' });

// ---------- 6. ORF 配置 + 序列 ORF 轨道 ----------
await page.getByText('分析', { exact: true }).last().click();
await sleep(700);
await page.getByText('ORF 预测', { exact: true }).first().click();
await sleep(900);
const orfText = await body();
const customInput = await page.locator('input[placeholder="自定义密码子"]').count();
check(
  'ORF 页含起始密码子/自定义密码子/最短氨基酸/链方向',
  orfText.includes('起始密码子') && customInput > 0 && orfText.includes('最短氨基酸') && orfText.includes('链方向'),
  orfText.replace(/\n/g, ' ').slice(0, 120),
);
check('ORF 页含「在序列模块中显示」', orfText.includes('在序列模块中显示'), orfText.replace(/\n/g, ' ').slice(0, 120));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_orf.png' });

const minAa = page.locator('input[aria-label="最短氨基酸"]');
await minAa.fill('30');
await page.getByText('显示', { exact: true }).last().click();
await sleep(1200);
const orfAfter = await body();
check('ORF 预测产出结果', /ORF|个开放阅读框|found/i.test(orfAfter), orfAfter.replace(/\n/g, ' ').slice(0, 140));

await page.getByText('序列', { exact: true }).last().click();
await sleep(1200);
const orfBars = await countOrfBars();
check('序列页出现 ORF 轨道条', orfBars > 0, `bars=${orfBars}`);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_orf_track.png' });

// 关闭「在序列模块中显示」→ 轨道消失
await page.getByText('分析', { exact: true }).last().click();
await sleep(600);
await page.getByText('ORF 预测', { exact: true }).first().click();
await sleep(800);
await page.locator('input[aria-label="在序列模块中显示"]').click();
await page.getByText('显示', { exact: true }).last().click();
await sleep(600);
await page.getByText('序列', { exact: true }).last().click();
await sleep(1000);
const barsOff = await countOrfBars();
check('关闭「在序列模块中显示」后 ORF 轨道消失', barsOff === 0, `bars=${barsOff}`);

// 重新打开，恢复轨道
await page.getByText('分析', { exact: true }).last().click();
await sleep(600);
await page.getByText('ORF 预测', { exact: true }).first().click();
await sleep(800);
await page.locator('input[aria-label="在序列模块中显示"]').click();
await page.getByText('显示', { exact: true }).last().click();
await sleep(600);
await page.getByText('序列', { exact: true }).last().click();
await sleep(1000);
check('重新打开后 ORF 轨道恢复', (await countOrfBars()) > 0);

// ---------- 7. 序列框选对齐 ----------
await page.evaluate(() => {
  const el = document.querySelector('.gp-no-scrollbar');
  if (el) el.scrollTop = 0;
});
await sleep(500);
const geometry = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  if (!scroll) return null;
  const spans = Array.from(scroll.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
  const rects = spans.slice(0, 80).map((s) => {
    const r = s.getBoundingClientRect();
    return { ch: s.textContent, x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const row = rects.slice(0, 10);
  return { row, scroll: scroll.getBoundingClientRect().toJSON() };
});
if (geometry === null || geometry.row.length < 10) {
  check('可以定位到碱基列', false);
} else {
  const a = geometry.row[2];
  const b = geometry.row[7];
  await page.mouse.move(a.x + a.w / 2, a.y + a.h / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2, { steps: 12 });
  await page.mouse.up();
  await sleep(600);
  const overlay = await page.evaluate(() => {
    const wanted = 'rgb(246, 201, 138)';
    let best = null;
    for (const el of document.querySelectorAll('div')) {
      if (getComputedStyle(el).backgroundColor !== wanted) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 2 && r.height > 2) {
        if (best === null || r.width * r.height > best.w * best.h) {
          best = { x: r.x, y: r.y, w: r.width, h: r.height };
        }
      }
    }
    return best;
  });
  if (overlay === null) {
    check('选区高亮层可见', false);
  } else {
    const expectedW = (b.x - a.x) + b.w;
    const dx = Math.abs(overlay.x - a.x);
    const dw = Math.abs(overlay.w - expectedW);
    check('框选起点与碱基列对齐（≤2px）', dx <= 2, `dx=${dx.toFixed(2)}`);
    check('框选宽度与碱基列对齐（≤3px）', dw <= 3, `dw=${dw.toFixed(2)} expected=${expectedW.toFixed(1)} actual=${overlay.w.toFixed(1)}`);
  }
}
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r6_seq.png' });

// ---------- 8. 控制台错误 ----------
check('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

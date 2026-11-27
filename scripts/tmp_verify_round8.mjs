/**
 * 第三轮验收：ORF 分行、显示氨基酸/translation、单击光标、长按插入/替换/删除、
 * 标注表批量删除、标注编辑删除、Tm/GC 小窗不再遮挡弹窗。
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
const baseRects = (limit = 60) =>
  page.evaluate((n) => {
    const scroll = document.querySelector('.gp-no-scrollbar');
    if (!scroll) return [];
    return Array.from(scroll.querySelectorAll('span'))
      .filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''))
      .slice(0, n)
      .map((s) => {
        const r = s.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      });
  }, limit);
const dragBases = async (from, to) => {
  const rects = await baseRects(Math.max(from, to) + 2);
  const a = rects[from];
  const b = rects[to];
  await page.mouse.move(a.x + a.w / 2, a.y + a.h / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2, { steps: 12 });
  await page.mouse.up();
  await sleep(500);
};
const bubbleText = () =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('div')) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' && style.zIndex === '1200') {
        return el.textContent ?? '';
      }
    }
    return '';
  });
const openMore = async () => {
  await page.locator('button[aria-label="more"]').click();
  await sleep(450);
};
const aaChipCount = () =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[title]')).filter((el) => /^[A-Z*]$|^Stop$/.test(el.getAttribute('title') ?? '')).length,
  );

// 导入样例
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await sleep(1500);

// ---------- 1. ORF 分行 ----------
await page.getByText('分析', { exact: true }).last().click();
await sleep(600);
await page.getByText('ORF 预测', { exact: true }).first().click();
await sleep(700);
await page.locator('input[aria-label="最短氨基酸"]').fill('30');
await page.getByText('显示', { exact: true }).last().click();
await sleep(700);
await page.getByText('序列', { exact: true }).last().click();
await sleep(1200);

const orfLayout = await page.evaluate(() => {
  const nodes = Array.from(document.querySelectorAll('[title$=" aa"]')).map((el) => {
    const r = el.getBoundingClientRect();
    return { title: el.getAttribute('title'), top: Math.round(r.top), left: r.left, width: r.width };
  });
  const groups = new Map();
  for (const n of nodes) {
    const key = n.top;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  let overlap = 0;
  for (const list of groups.values()) {
    const sorted = list.slice().sort((a, b) => a.left - b.left);
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].left + 0.5 < sorted[i - 1].left + sorted[i - 1].width) overlap += 1;
    }
  }
  return { count: nodes.length, groups: groups.size, overlap };
});
check('ORF 已显示', orfLayout.count > 0, `nodes=${orfLayout.count}`);
check('重叠 ORF 自动分行（≥2 行）', orfLayout.groups >= 2, `rows=${orfLayout.groups}`);
check('同一行内 ORF 不再相互重叠', orfLayout.overlap === 0, `overlap=${orfLayout.overlap}`);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r8_orf_lanes.png' });

// ---------- 2. 单击 = 光标；拖动 = 框选 ----------
await dragBases(0, 10);
const afterDrag = await bubbleText();
check('拖动框选得到多碱基选区', /\d+ bp/.test(afterDrag) && !/\b1 bp\b/.test(afterDrag), afterDrag.slice(0, 60));

const rects = await baseRects(12);
const tap = rects[5];
await page.mouse.click(tap.x + tap.w / 2, tap.y + tap.h / 2);
await sleep(400);
const afterTap = await bubbleText();
check(
  '单击选区内部收成 1bp 光标',
  afterTap.startsWith('6..6') && afterTap.includes('1 bp'),
  afterTap.slice(0, 60),
);

// ---------- 3. 显示氨基酸 + translation 自动生成 ----------
const aaBefore = await aaChipCount();
await dragBases(0, 29);
await openMore();
const bubbleWhenMenu = await bubbleText();
check('⋮ 打开时 Tm/GC 小窗让位（不遮挡菜单）', bubbleWhenMenu === '', bubbleWhenMenu.slice(0, 30));
await page.getByText('添加标注', { exact: true }).last().click();
await sleep(700);
const nameInput = page.locator('input').first();
await nameInput.fill('蛋白测试');
await page.locator('input[aria-label="显示氨基酸"]').click();
await sleep(400);
const editorText = await body();
check('显示氨基酸后限定符出现 translation', editorText.includes('translation'), editorText.replace(/\n/g, ' ').slice(0, 100));
await page.getByRole('button', { name: '添加', exact: true }).last().click();
await sleep(1000);
const afterAdd = await body();
check('标注保存成功', afterAdd.includes('已添加标注') || afterAdd.includes('蛋白测试'));
const aaAfter = await aaChipCount();
check('序列页出现新标注的氨基酸', aaAfter > aaBefore, `before=${aaBefore} after=${aaAfter}`);

// 标注详情里 translation 限定符存在
await page.getByText('图谱', { exact: true }).last().click();
await sleep(800);
await page.getByText('标注表', { exact: true }).first().click();
await sleep(800);
const overlay = page.locator('[data-gp-overlay="true"]').last();
await overlay.locator('input[aria-label="搜索标注"]').fill('蛋白测试');
await sleep(500);
await overlay.getByText('蛋白测试', { exact: true }).first().click();
await sleep(600);
const detailText = await body();
check('标注详情含 translation 限定符', detailText.includes('translation') && detailText.includes('LGATQSPSLG'), detailText.replace(/\n/g, ' ').slice(0, 160));
check('标注详情有删除标注按钮', detailText.includes('删除标注'));
await overlay.getByText(/返回列表/).first().click().catch(() => {});
await sleep(400);
// 关闭标注表浮层，回到序列页继续操作
await overlay.locator('button[aria-label="关闭"]').click().catch(async () => {
  await page.keyboard.press('Escape');
});
await sleep(500);

// ---------- 4. 非 3 倍数报错 ----------
await page.getByText('序列', { exact: true }).last().click();
await sleep(800);
console.log('overlays before drag:', await page.evaluate(() => document.querySelectorAll('[data-gp-overlay="true"]').length));
await dragBases(0, 30);
await openMore();
await page.getByText('添加标注', { exact: true }).last().click();
await sleep(600);
console.log('overlays after add-feature click:', await page.evaluate(() => document.querySelectorAll('[data-gp-overlay="true"]').length));
console.log('body after add-feature click:', (await body()).replace(/\n/g, ' ').slice(0, 160));
await page.locator('input').first().fill('错误测试');
// 起始 1 / 结束 29 → 29 bp，故意不是 3 的倍数
await page.locator('input').nth(3).fill('29');
await page.locator('input[aria-label="显示氨基酸"]').click();
await sleep(300);
console.log('editor inputs:', await page.evaluate(() =>
  Array.from(document.querySelectorAll('input')).map((i) => ({ label: i.getAttribute('aria-label'), value: i.value, checked: i.checked })),
));
await page.getByRole('button', { name: '添加', exact: true }).last().click();
await sleep(700);
const errText = await body();
check('非 3 倍数时提示报错且不保存', errText.includes('不是 3 的倍数'), errText.replace(/\n/g, ' ').slice(0, 120));
await page.locator('[data-gp-overlay="true"]').last().getByRole('button', { name: '取消', exact: true }).last().click();
await sleep(400);

// ---------- 5. 长按菜单：插入碱基 / 替换碱基 / 删除碱基 ----------
const r2 = await baseRects(40);
const p2 = r2[10];
await page.mouse.move(p2.x + p2.w / 2, p2.y + p2.h / 2);
await page.mouse.down();
await sleep(750);
await page.mouse.up();
await sleep(500);
const ctx = await page.locator('[data-gp-overlay="true"]').last().innerText();
check('长按菜单文案正确（替换碱基/插入碱基/删除碱基）',
  ctx.includes('替换碱基') && ctx.includes('插入碱基') && ctx.includes('删除碱基') && !ctx.includes('剪切'),
  ctx.replace(/\n/g, ' ').slice(0, 120));
await page.getByText('插入碱基', { exact: true }).last().click();
await sleep(600);
await page.locator('[data-gp-overlay="true"] textarea:not([readonly])').last().fill('GGG');
await page.getByRole('button', { name: '插入碱基', exact: true }).last().click();
await sleep(900);
const inserted = await body();
check('插入碱基后长度 +3', inserted.includes('4,735 bp'), inserted.replace(/\n/g, ' ').slice(0, 80));

// 沿用插入后仍保留的选区，长按打开菜单
const r3 = await baseRects(45);
await page.mouse.move(r3[10].x + r3[10].w / 2, r3[10].y + r3[10].h / 2);
await page.mouse.down();
await sleep(750);
await page.mouse.up();
await sleep(500);
await page.getByText('删除碱基', { exact: true }).last().click();
await sleep(500);
const confirmText = await body();
check('删除碱基有二次确认', /删除选中的 \d+ 个碱基/.test(confirmText), confirmText.replace(/\n/g, ' ').slice(0, 100));
await page.getByRole('button', { name: '删除', exact: true }).last().click();
await sleep(900);
const deleted = await body();
check('确认后删除成功', !deleted.includes('4,735 bp'), deleted.replace(/\n/g, ' ').slice(0, 80));

// ---------- 6. 标注表批量删除 ----------
await page.getByText('图谱', { exact: true }).last().click();
await sleep(700);
await page.getByText('标注表', { exact: true }).first().click();
await sleep(800);
const countBefore = (await body()).match(/显示\s*([\d,]+)\s*\/\s*([\d,]+)/);
const boxes = page.locator('input[aria-label="选择该标注"]');
await boxes.nth(0).click();
await boxes.nth(1).click();
await sleep(300);
check('标注表可多选', (await body()).includes('已选 2 项'));
await page.getByText('批量删除', { exact: true }).click();
await sleep(500);
await page.getByRole('button', { name: '删除', exact: true }).last().click();
await sleep(900);
const countAfter = (await body()).match(/显示\s*([\d,]+)\s*\/\s*([\d,]+)/);
const totalBefore = countBefore ? Number(countBefore[2].replace(/,/g, '')) : -1;
const totalAfter = countAfter ? Number(countAfter[2].replace(/,/g, '')) : -2;
check('批量删除后标注总数 -2', totalAfter === totalBefore - 2, `${totalBefore} -> ${totalAfter}`);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r8_annotation_batch.png' });

check('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

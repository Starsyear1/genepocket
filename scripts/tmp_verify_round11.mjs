/**
 * 第十一轮验收：复制 6 种 + BLAST、酶字号/切口、刻度对齐、设置弹窗、反馈邮箱、酶详情二次打开。
 */
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const URL = 'http://127.0.0.1:5201/';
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
const baseRects = (limit = 40) =>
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

// 导入样例
const chooserPromise = page.waitForEvent('filechooser');
await page.getByLabel('新建').click();
await page.getByText('导入序列', { exact: true }).last().click();
const chooser = await chooserPromise;
await chooser.setFiles('sample/pGP-EGFP.gb');
await sleep(1600);

// ---------- 1. 刻度与碱基对齐 ----------
const alignment = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  if (!scroll) return null;
  // 刻度竖线：父容器高 28（刻度尺层）、宽约 1px、高 6~12
  const ticks = Array.from(scroll.querySelectorAll('div')).filter((el) => {
    const s = getComputedStyle(el);
    const parent = el.parentElement;
    return (
      s.position === 'absolute' &&
      parseFloat(s.width) <= 1.5 &&
      parseFloat(s.height) >= 6 &&
      parseFloat(s.height) <= 12 &&
      parent !== null &&
      Math.abs(parent.getBoundingClientRect().height - 28) < 1.5
    );
  });
  let worst = 0;
  let checked = 0;
  for (const tick of ticks) {
    // tick → 刻度尺层 → 整行内容层（含正/反链 + 刻度尺）
    const content = tick.parentElement?.parentElement;
    if (content === null || content === undefined) continue;
    const bases = Array.from(content.querySelectorAll('span')).filter((s) =>
      /^[acgtnACGTN]$/.test(s.textContent ?? ''),
    );
    if (bases.length === 0) continue;
    const centers = bases.map((s) => {
      const r = s.getBoundingClientRect();
      return r.x + r.width / 2;
    });
    const x = tick.getBoundingClientRect().x + 0.5;
    worst = Math.max(worst, Math.min(...centers.map((c) => Math.abs(c - x))));
    checked += 1;
  }
  return { ticks: ticks.length, checked, worst: Number(worst.toFixed(2)) };
});
check(
  '刻度线对齐碱基中心（最大误差 < 1.2px）',
  alignment !== null && alignment.checked > 0 && alignment.worst < 1.2,
  JSON.stringify(alignment),
);

// ---------- 2. 酶名字号 = 碱基字号 ----------
const fontSizes = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  if (!scroll) return null;
  const base = Array.from(scroll.querySelectorAll('span')).find((s) => /^[acgtn]$/.test(s.textContent ?? ''));
  const labels = Array.from(scroll.querySelectorAll('span[role="button"]'));
  const baseFont = base === undefined ? 0 : parseFloat(getComputedStyle(base).fontSize);
  const fonts = labels.map((el) => parseFloat(getComputedStyle(el).fontSize));
  return {
    base: baseFont,
    enzymeLabels: labels.length,
    enzyme: fonts[0] ?? 0,
    allSame: fonts.every((f) => Math.abs(f - baseFont) < 0.6),
    texts: labels.slice(0, 3).map((el) => el.textContent),
  };
});
check(
  '酶名字号与碱基一致',
  fontSizes !== null && fontSizes.enzymeLabels > 0 && fontSizes.allSame,
  JSON.stringify(fontSizes),
);

// ---------- 3. 点击酶名 → 识别序列 + 切口痕迹 ----------
const enzymeLabel = page.locator('.gp-no-scrollbar span[role="button"]').first();
await enzymeLabel.click({ force: true });
await sleep(700);
const quickText = await page.evaluate(() => {
  const frames = Array.from(document.querySelectorAll('[data-gp-overlay="true"]'));
  return frames.map((el) => el.textContent ?? '').join('\n');
});
check('单击酶名出现识别序列信息卡', /识别序列/.test(quickText) && /平末端|突出/.test(quickText), quickText.replace(/\n/g, ' ').slice(0, 120));
const cutLine = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  if (!scroll) return null;
  const paths = Array.from(scroll.querySelectorAll('svg path')).filter((p) => {
    const s = getComputedStyle(p);
    return s.stroke !== 'none' && parseFloat(s.strokeWidth) >= 1;
  });
  return {
    count: paths.length,
    d: paths[0]?.getAttribute('d') ?? '',
    segments: (paths[0]?.getAttribute('d') ?? '').split('L').length - 1,
  };
});
check(
  '切口为实线折线（≥2 段 L）',
  cutLine !== null && cutLine.count > 0 && cutLine.segments >= 2 && !cutLine.d.includes('dash'),
  JSON.stringify(cutLine),
);
// 数字必须在碱基上方
const numberAbove = await page.evaluate(() => {
  const scroll = document.querySelector('.gp-no-scrollbar');
  if (!scroll) return null;
  const bases = Array.from(scroll.querySelectorAll('span')).filter((s) => /^[acgtnACGTN]$/.test(s.textContent ?? ''));
  if (bases.length === 0) return null;
  const baseRect = bases[0].getBoundingClientRect();
  const numbers = Array.from(scroll.querySelectorAll('span')).filter((el) => /^\d{1,3}$/.test((el.textContent ?? '').trim()));
  const sameRow = numbers.filter((el) => {
    const r = el.getBoundingClientRect();
    return Math.abs(r.x - baseRect.x) < 400 && r.y < baseRect.y && r.y > baseRect.y - 80;
  });
  return {
    numbers: numbers.length,
    above: sameRow.length,
    numberBottom: sameRow[0] === undefined ? 0 : sameRow[0].getBoundingClientRect().bottom,
    baseTop: baseRect.y,
  };
});
check(
  '坐标数字位于碱基上方',
  numberAbove !== null && numberAbove.above > 0 && numberAbove.numberBottom <= numberAbove.baseTop + 1,
  JSON.stringify(numberAbove),
);
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r12_enzyme_cut.png' });

// 关闭快捷卡
await page.mouse.click(195, 120);
await sleep(400);

// ---------- 4. 复制 6 种 + BLAST ----------
const rects = await baseRects(30);
await page.mouse.move(rects[2].x + rects[2].w / 2, rects[2].y + rects[2].h / 2);
await page.mouse.down();
await page.mouse.move(rects[18].x + rects[18].w / 2, rects[18].y + rects[18].h / 2, { steps: 12 });
await page.mouse.up();
await sleep(500);
check('框选出现信息泡', (await bubbleText()).includes('bp'), await bubbleText());
await page.evaluate(() => {
  for (const el of document.querySelectorAll('button')) {
    if ((el.textContent ?? '').trim() === '复制') {
      el.click();
      return;
    }
  }
});
await sleep(600);
const copyText = await body();
check('复制弹窗含 6 种序列', ['DNA 序列', 'DNA 反向序列', 'RNA 序列', 'RNA 反向序列', '氨基酸序列', '氨基酸反向序列'].every((x) => copyText.includes(x)), copyText.replace(/\n/g, ' ').slice(0, 200));
check('复制弹窗含 NCBI / CNCB BLAST', copyText.includes('NCBI BLAST') && copyText.includes('CNCB BLAST'));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r11_copy_sheet.png' });
await page.keyboard.press('Escape');
await sleep(400);

// ---------- 5. 酶切分析二次查看 ----------
await page.getByText('分析', { exact: true }).last().click();
await sleep(600);
await page.getByText('酶切分析', { exact: true }).first().click();
await sleep(900);
const enzymeRow = page.locator('button').filter({ hasText: /位点/ }).first();
if ((await enzymeRow.count()) > 0) {
  await enzymeRow.click();
  await sleep(900);
  const opened1 = (await page.locator('[data-gp-overlay="true"]').count()) > 0;
  await page.keyboard.press('Escape');
  await sleep(700);
  await enzymeRow.click();
  await sleep(900);
  const opened2 = (await page.locator('[data-gp-overlay="true"]').count()) > 0;
  check('同一酶第二次点击仍能打开详情', opened1 && opened2, `first=${opened1} second=${opened2}`);
  await page.keyboard.press('Escape');
  await sleep(400);
} else {
  check('同一酶第二次点击仍能打开详情', false, '未找到酶行');
}

// ---------- 6. ORF 底部按钮 ----------
await page.getByText('分析', { exact: true }).last().click();
await sleep(500);
await page.getByText('ORF 预测', { exact: true }).first().click();
await sleep(700);
const orfText = await body();
check('ORF 底部为「确定（保存配置）」', orfText.includes('确定（保存配置）'), orfText.replace(/\n/g, ' ').slice(0, 160));

// ---------- 7. 设置：Tm 弹窗 / 反馈邮箱 / 关于 AI ----------
await page.getByText('设置', { exact: true }).last().click();
await sleep(700);
await page.getByText('Tm 计算参数', { exact: true }).first().click();
await sleep(700);
const tmText = await body();
check('Tm 参数以弹窗展示', tmText.includes('引物浓度') && tmText.includes('恢复默认'), tmText.replace(/\n/g, ' ').slice(0, 120));
await page.keyboard.press('Escape');
await sleep(500);
const settingsText = await body();
check('设置页副标题为「口袋基因」', settingsText.includes('口袋基因') && !settingsText.includes('手机上的质粒浏览器'), settingsText.replace(/\n/g, ' ').slice(0, 80));
await page.getByText('默认打开方式', { exact: true }).first().click();
await sleep(500);
const defaultOpenText = await body();
check('默认打开方式弹窗含说明与「去设置」', defaultOpenText.includes('默认打开方式') && defaultOpenText.includes('去设置'), defaultOpenText.replace(/\n/g, ' ').slice(0, 120));
await page.getByText('取消', { exact: true }).last().click();
await sleep(400);
await page.getByText('意见反馈', { exact: true }).first().click();
await sleep(600);
const fbText = await body();
check('反馈弹窗含 QQ 邮箱', fbText.includes('2956333532@qq.com'), fbText.replace(/\n/g, ' ').slice(0, 140));
check('反馈弹窗不再显示「点击写邮件」提示行', !fbText.includes('点击写邮件'));
await page.screenshot({ path: 'D:/Documents/Trae-CN/temp_20261115_01/r12_feedback.png' });
await page.keyboard.press('Escape');
await sleep(500);
await page.getByText('关于', { exact: true }).first().click();
await sleep(600);
const aboutText = await body();
check('关于含 DeepSeek-V4.1-Flash 说明', aboutText.includes('DeepSeek-V4.1-Flash'), aboutText.replace(/\n/g, ' ').slice(-160));

check('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
await browser.close();
process.exit(failed.length === 0 ? 0 : 1);

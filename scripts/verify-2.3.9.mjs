/** 2.3.9 界面冒烟：标签库导出、序列页自动标注弹窗、pLannotate 序列分析入口。 */
import { chromium } from 'playwright-core';

const URL_BASE = 'http://localhost:5205/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const HIS = 'CACCATCACCATCACCATCACCATCACCAT';
const T7 = 'TAATACGACTCACTATAGGG';
const FLAG = 'GACTACAAAGACGATGACGACAAG';
const PAD = 20;
const SEQ = `${'G'.repeat(PAD)}${HIS}${'A'.repeat(PAD)}${T7}${'A'.repeat(PAD)}${FLAG}${'C'.repeat(PAD)}`;

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      console.log('[console.error]', msg.text());
    }
  });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.evaluate(async (sequence) => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    await useDocStore.getState().createSequenceDoc('ui-e2e', sequence, 'linear');
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('seq');
  }, SEQ);
  await page.waitForTimeout(600);

  // 1. 序列页更多菜单：自动标注走弹窗
  await page.getByRole('button', { name: 'more' }).click();
  await page.waitForTimeout(400);
  const menuText = await page.locator('body').innerText();
  check('更多菜单存在自动标注入口', menuText.includes('自动标注全序列'));
  check('更多菜单不再有 pLannotate 入口', !menuText.includes('在线深度注释'));
  await page.getByText('自动标注全序列', { exact: false }).click();
  await page.waitForTimeout(700);
  const dialog = page.locator('[role="dialog"]').filter({ hasText: '自动注释' });
  check('自动标注打开预览弹窗', (await dialog.count()) > 0);
  const dialogText = await dialog.innerText();
  check('弹窗显示候选元件数量', /找到 \d+ 个常见元件/.test(dialogText), dialogText.split('\n').slice(0, 3).join(' / '));
  check('弹窗列出 10xHis', dialogText.includes('10xHis'));
  check('弹窗复选框未默认勾选', (await dialog.locator('input[type="checkbox"]:checked').count()) === 0);
  await dialog.getByRole('button', { name: 'close' }).click();
  await page.waitForTimeout(300);

  // 2. 工具页：pLannotate 卡片位于「序列分析」分组
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('analyze');
  });
  await page.waitForTimeout(500);
  const groupInfo = await page.evaluate(() => {
    const titles = [...document.querySelectorAll('p')];
    const title = titles.find((el) => el.textContent?.trim() === '序列分析');
    const group = title?.parentElement ?? null;
    return {
      found: title !== undefined,
      inSequenceGroup: group?.innerText.includes('在线深度注释') ?? false,
      order: titles.map((el) => el.textContent?.trim()).filter((text) => text === '序列分析' || text === '通用工具'),
    };
  });
  check('工具页存在序列分析分组', groupInfo.found);
  check('pLannotate 卡片位于序列分析分组', groupInfo.inSequenceGroup);
  check('序列分析在通用工具之前', JSON.stringify(groupInfo.order) === JSON.stringify(['序列分析', '通用工具']));
  await page.getByText('在线深度注释（pLannotate）', { exact: false }).first().click();
  await page.waitForTimeout(500);
  check(
    '序列分析可进入 pLannotate 页',
    (await page.getByText('pLannotate 在线深度注释').count()) > 0,
  );

  // 3. 标签管理导出按钮
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().goSubPage('settings');
  });
  await page.waitForTimeout(500);
  await page.getByText('自动注释标签管理').first().click();
  await page.waitForTimeout(700);
  const sheet = page.locator('body');
  check('标签管理显示 Excel 导出', (await sheet.getByRole('button', { name: 'Excel' }).count()) > 0);
  check('标签管理显示 FASTA 导出', (await sheet.getByRole('button', { name: 'FASTA' }).count()) > 0);
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  process.exitCode = 1;
}

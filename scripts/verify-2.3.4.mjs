/** 2.3.4 界面冒烟：引物库只读/跳转、自动注释默认不选、反选、导出入口、导出宽度。 */
import { chromium } from 'playwright-core';

const URL_BASE = 'http://127.0.0.1:5203/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SEQUENCE =
  'GGGGGTAATACGACTCACTATAGGGGCATCCGATCGATCGATCGATTTTTTTTTTAAAAAAAAAA';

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
    if (msg.type() === 'error') console.log('[console.error]', msg.text());
  });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.evaluate(async (sequence) => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    await useDocStore.getState().createSequenceDoc('smoke-test', sequence, 'linear');
    const doc = useDocStore.getState().current;
    if (doc === null) throw new Error('create doc failed');
    const primerSequence = 'GCATCCGATCGATCGATCGA';
    const start = doc.sequence.indexOf(primerSequence);
    useDocStore.getState().addPrimers([
      {
        name: 'P-smoke',
        sequence: primerSequence,
        bindStart: start,
        bindEnd: start + primerSequence.length,
        strand: 1,
        tm: 60,
        color: '#2F6FED',
      },
    ]);
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('seq');
  }, SEQUENCE);
  await page.waitForTimeout(900);

  const state = () =>
    page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      const { useDocStore } = await import('/src/store/docStore.ts');
      const { usePrimerLibraryStore } = await import('/src/store/primerLibraryStore.ts');
      return {
        tab: useUiStore.getState().tab,
        focusBase: useUiStore.getState().focusBase,
        highlight: useUiStore.getState().highlight,
        docName: useDocStore.getState().current?.name ?? null,
        primers: useDocStore.getState().current?.primers.length ?? 0,
        libraryEntries: usePrimerLibraryStore.getState().entries.length,
      };
    });
  console.log('state', await state());
  const direct = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    const { findAutoAnnotationCandidates } = await import('/src/core/autoAnnotate.ts');
    const { activeFeatureEntries, useFeatureLibraryStore } = await import(
      '/src/store/featureLibraryStore.ts'
    );
    const doc = useDocStore.getState().current;
    const entries = activeFeatureEntries(useFeatureLibraryStore.getState());
    const found = findAutoAnnotationCandidates({
      sequence: doc.sequence,
      topology: doc.topology,
      features: doc.features,
      entries,
    });
    return { entries: entries.length, found: found.length, names: found.slice(0, 8).map((c) => c.name) };
  });
  console.log('direct scan', direct);

  // ---- 1. 标注表：自动注释默认不选 + 全选/全不选/反选 + 导出入口 ----
  await page.evaluate(async () => {
    const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
    useGpOverlayStore.getState().open('annotations');
  });
  await page.waitForTimeout(500);
  const annotHeader = await page.evaluate(() => document.body.innerText);
  check('标注表有 Excel/FASTA 导出入口', annotHeader.includes('Excel') && annotHeader.includes('FASTA'));
  await page.getByText('自动注释', { exact: false }).first().click();
  await page.waitForTimeout(500);
  const dialogInfo = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].pop();
    if (!dialog) return null;
    const checks = [...dialog.querySelectorAll('input[type="checkbox"]')];
    return {
      checked: checks.filter((c) => c.checked).length,
      total: checks.length,
      text: dialog.innerText,
    };
  });
  console.log('dialog', dialogInfo);
  check(
    '自动注释默认全不选',
    dialogInfo !== null && dialogInfo.checked === 0,
    `checked=${dialogInfo?.checked}/${dialogInfo?.total}`,
  );
  check(
    '自动注释有全选/全不选/反选',
    dialogInfo !== null &&
      dialogInfo.text.includes('全选') &&
      dialogInfo.text.includes('全不选') &&
      dialogInfo.text.includes('反选'),
  );
  const selectAllBtn = page.locator('[role="dialog"]').last().getByText('全选', { exact: true });
  await selectAllBtn.click();
  await page.waitForTimeout(200);
  const afterSelect = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].pop();
    return [...(dialog?.querySelectorAll('input[type="checkbox"]') ?? [])].filter((c) => c.checked).length;
  });
  check('自动注释点击全选后选中', afterSelect > 0, `checked=${afterSelect}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
    useGpOverlayStore.getState().close();
  });

  // ---- 2. 引物表：默认不选 + 通用/自动注释入口 ----
  await page.evaluate(async () => {
    const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
    useGpOverlayStore.getState().open('primers');
  });
  await page.waitForTimeout(400);
  const primerHeader = await page.evaluate(() => document.body.innerText);
  check('引物表有自动注释与通用引物入口', primerHeader.includes('自动注释') && primerHeader.includes('通用引物'));
  check('引物表有反选', primerHeader.includes('反选'));
  await page.evaluate(async () => {
    const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
    useGpOverlayStore.getState().close();
  });

  // ---- 3. 设置：引物库只读 + 查看位置 ----
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().goSubPage('settings');
  });
  await page.waitForTimeout(1500);
  console.log('settings tab state', await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    return { tab: useUiStore.getState().tab, has: document.body.innerText.includes('引物库') };
  }));
  await page.getByText('引物库', { exact: true }).first().click();
  await page.waitForTimeout(900);
  const libText = await page.evaluate(() => document.body.innerText);
  check('引物库只读（无新建/编辑/删除/批量重命名）',
    !libText.includes('新建') && !libText.includes('批量重命名') && !libText.includes('删除引物'));
  check('引物库有查看位置', libText.includes('查看位置'));
  check('引物库提示只读', libText.includes('只读'));

  // ---- 4. 引物库跳转 ----
  const beforeJump = await state();
  const viewBtn = page.getByText('查看位置', { exact: true }).first();
  const hasView = (await viewBtn.count()) > 0;
  if (hasView) {
    await viewBtn.click();
    await page.waitForTimeout(1200);
    const afterJump = await state();
    check(
      '查看位置跳转到序列视图并定位',
      afterJump.tab === 'seq' && afterJump.focusBase !== null,
      `tab=${afterJump.tab} focusBase=${afterJump.focusBase} lib=${beforeJump.libraryEntries}`,
    );
    check('跳转后高亮该引物区间', afterJump.highlight !== null);
  } else {
    check('查看位置跳转到序列视图并定位', false, 'no 查看位置 button');
  }

  // ---- 5. 通用引物库导入提示不含擎科/生工 ----
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().goSubPage('settings');
  });
  await page.waitForTimeout(600);
  await page.getByText('通用引物库', { exact: true }).first().click();
  await page.waitForTimeout(600);
  await page.getByText('导入通用引物库', { exact: true }).first().click();
  await page.waitForTimeout(400);
  const importText = await page.evaluate(() => document.body.innerText);
  check('通用引物库导入提示不含公司名', !importText.includes('擎科') && !importText.includes('生工'));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // ---- 6. 导出换行宽度 6 档 ----
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().goSubPage('settings');
  });
  await page.waitForTimeout(800);
  const widths = await page.evaluate(() =>
    [...document.querySelectorAll('button, [role="button"], label')]
      .map((el) => (el.textContent ?? '').trim())
      .filter((text) => /^(50|60|70|80|100|120)$/.test(text)),
  );
  check(
    '导出换行宽度可选 50/60/70/80/100/120',
    ['50', '60', '70', '80', '100', '120'].every((n) => widths.includes(n)),
    widths.join(','),
  );
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length > 0) process.exitCode = 1;

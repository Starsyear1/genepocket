/**
 * impl-ui 验收脚本：标注编辑器（GenePad 化）+ 搜索增强（IUPAC / 氨基酸 / 标签）。
 * 用法：node scripts/verify-impl-ui.mjs [devServerUrl]
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const URL_BASE = process.argv[2] ?? 'http://localhost:5199/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SHOT = (name) => `D:/WorkBuddy/2026-11-15-01-44-42/genepocket/.verify/${name}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });

  const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
  await page.evaluate(async (text) => {
    const bytes = new TextEncoder().encode(text);
    const { useDocStore } = await import('/src/store/docStore.ts');
    const outcome = await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
    if (outcome.kind !== 'doc') throw new Error(`import failed: ${outcome.kind}`);
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('seq');
  }, gb);
  await page.waitForTimeout(500);

  // ------------------------------------------------------------------
  // 1) 标注编辑器：新建模式浮层布局
  // ------------------------------------------------------------------
  await page.evaluate(() => {
    const { useGpOverlayStore } = window.__gpStores ?? {};
    // 直接通过 store 打开（触发点由 impl-seq 接长按，这里验证浮层本身）
    return import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
      useGpOverlayStore.getState().open('featureEditor', { range: { start: 100, end: 300 } });
    });
  });
  await page.waitForTimeout(600);
  const overlayText = await page.evaluate(() => document.body.innerText);
  check('浮层标题为「添加标注」', overlayText.includes('添加标注'));
  check('包含「显示氨基酸」开关', overlayText.includes('显示氨基酸'));
  check('包含「+ 添加分段」按钮', overlayText.includes('添加分段'));
  check('包含方向三段（正向/反向/无）', overlayText.includes('正向') && overlayText.includes('反向') && overlayText.includes('无'));
  check('包含「限定符」区块', overlayText.includes('限定符'));
  check('包含「在图谱和序列中显示」开关', overlayText.includes('在图谱和序列中显示'));
  check('底部有取消/添加按钮', overlayText.includes('取消') && overlayText.includes('添加'));
  // 默认名称 = Feature N
  const nameValue = await page.getByLabel('名称').inputValue();
  check('名称默认 Feature N', /^Feature \d+$/.test(nameValue), nameValue);
  // 起始/结束从 payload.range 预填（1-based）
  const startVal = await page.getByLabel('起始').inputValue();
  const endVal = await page.getByLabel('结束').inputValue();
  check('起始预填 101', startVal === '101', startVal);
  check('结束预填 300', endVal === '300', endVal);
  await page.screenshot({ path: SHOT('feature-editor-new.png'), fullPage: false });
  // 整页截图（浮层很长，滚动截两段）
  await page.evaluate(() => {
    const box = [...document.querySelectorAll('div')].find((d) => d.scrollHeight > d.clientHeight + 100 && d.clientHeight > 300);
    if (box) box.scrollTop = 400;
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: SHOT('feature-editor-scrolled.png'), fullPage: false });

  // ------------------------------------------------------------------
  // 2) 填表 → 添加 → 断言 doc 特征正确（方向/颜色/限定符）
  // ------------------------------------------------------------------
  await page.getByLabel('名称').fill('EGFP-tag');
  await page.getByRole('combobox', { name: '类型' }).click();
  await page.getByRole('option', { name: 'tag' }).click();
  await page.getByRole('button', { name: '← 反向' }).click();
  await page.getByRole('button', { name: '#D32F2F' }).click();
  // 限定符：选择 → key=product, value=绿色荧光蛋白 → 保存（提交草稿行）
  await page.getByRole('button', { name: '选择' }).click();
  await page.getByRole('combobox', { name: 'key' }).click();
  await page.getByRole('option', { name: 'product' }).click();
  await page.getByLabel('value').fill('绿色荧光蛋白');
  await page.getByRole('button', { name: '保存', exact: true }).first().click();
  await page.waitForTimeout(200);
  const qualShown = await page.evaluate(() => document.body.innerText.includes('product'));
  check('限定符列表显示 product 行', qualShown);
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await page.waitForTimeout(400);

  const feat1 = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    const f = useDocStore.getState().current.features.at(-1);
    return { name: f.name, type: f.type, strand: f.strand, color: f.color, qualifiers: f.qualifiers, start: f.start, end: f.end };
  });
  check('特征已写入 docStore', feat1.name === 'EGFP-tag', JSON.stringify(feat1));
  check('strand = -1（负向）', feat1.strand === -1, String(feat1.strand));
  check('color = #D32F2F', feat1.color === '#D32F2F', feat1.color);
  check('qualifiers.product 正确', JSON.stringify(feat1.qualifiers).includes('绿色荧光蛋白'), JSON.stringify(feat1.qualifiers));
  check('外壳区间 100..300（0-based）', feat1.start === 100 && feat1.end === 300);

  // ------------------------------------------------------------------
  // 3) 分段特征：+ 添加分段 → 两段保存 → segments 正确
  // ------------------------------------------------------------------
  await page.evaluate(() =>
    import('/src/store/gpOverlayStore.ts').then(({ useGpOverlayStore }) => {
      useGpOverlayStore.getState().open('featureEditor', { range: { start: 100, end: 300 } });
    }),
  );
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '+ 添加分段' }).click();
  await page.waitForTimeout(200);
  await page.getByLabel('起始').nth(1).fill('350');
  await page.getByLabel('结束').nth(1).fill('400');
  await page.getByLabel('名称').fill('Join-feature');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await page.waitForTimeout(400);
  const feat2 = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    const f = useDocStore.getState().current.features.at(-1);
    return { name: f.name, start: f.start, end: f.end, segments: f.segments };
  });
  check(
    '分段特征 segments = [100..300, 349..400]',
    Array.isArray(feat2.segments) && feat2.segments.length === 2
      && feat2.segments[0].start === 100 && feat2.segments[0].end === 300
      && feat2.segments[1].start === 349 && feat2.segments[1].end === 400,
    JSON.stringify(feat2),
  );
  check('分段外壳 start=100 end=400', feat2.start === 100 && feat2.end === 400);

  // ------------------------------------------------------------------
  // 4) 编辑模式：featureId 载入 → 标题「编辑标注」→ 保存写回
  // ------------------------------------------------------------------
  await page.evaluate(async () => {
    const [{ useGpOverlayStore }, { useDocStore }] = await Promise.all([
      import('/src/store/gpOverlayStore.ts'),
      import('/src/store/docStore.ts'),
    ]);
    const f = useDocStore.getState().current.features.at(-1);
    useGpOverlayStore.getState().open('featureEditor', { featureId: f.id });
  });
  await page.waitForTimeout(400);
  const editTitle = await page.evaluate(() => document.body.innerText.includes('编辑标注'));
  check('编辑模式标题「编辑标注」', editTitle);
  const editName = await page.getByLabel('名称').inputValue();
  check('编辑模式名称预填', editName === 'Join-feature', editName);
  await page.getByLabel('名称').fill('Join-feature-2');
  await page.getByRole('button', { name: '保存', exact: true }).last().click();
  await page.waitForTimeout(400);
  const renamed = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    return useDocStore.getState().current.features.at(-1).name;
  });
  check('保存写回新名称', renamed === 'Join-feature-2', renamed);

  // ------------------------------------------------------------------
  // 5) 搜索：DNA 模式 IUPAC「YG」
  // ------------------------------------------------------------------
  const dnaSearch = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const ui = useUiStore.getState();
    ui.openSearch();
    ui.setSearchQuery('YG');
    const s = useUiStore.getState().search;
    ui.stepSearch(1);
    const after = useUiStore.getState().search;
    return {
      mode: s.mode, hits: s.hits, total: s.total, hitLen: s.hitLen,
      activeAfterStep: after.activeIndex,
    };
  });
  check('DNA IUPAC YG 命中数 > 0', dnaSearch.hits.length > 0, `hits=${dnaSearch.hits.length} total=${dnaSearch.total}`);
  check('hitLen = 2（= 查询长度）', dnaSearch.hitLen === 2, String(dnaSearch.hitLen));
  check('第一个命中可循环跳转', dnaSearch.activeAfterStep === 1 % Math.max(dnaSearch.hits.length, 1), String(dnaSearch.activeAfterStep));
  // SearchBar UI 截图（DNA 模式）
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOT('search-dna.png') });

  // ------------------------------------------------------------------
  // 6) 搜索：氨基酸模式「MKT」（pGP-EGFP 实际蛋白含 MKTV 段，帧 +1）
  // ------------------------------------------------------------------
  const aaSearch = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const ui = useUiStore.getState();
    ui.setSearchMode('aa');
    ui.setSearchQuery('MKT');
    const s = useUiStore.getState().search;
    return { mode: s.mode, hits: s.hits, total: s.total, hitLen: s.hitLen, frames: s.frames };
  });
  check('AA MKT 命中数 > 0', aaSearch.hits.length > 0, `total=${aaSearch.total} frames=${JSON.stringify(aaSearch.frames)}`);
  check('AA 命中 hitLen = 9（3×3bp）', aaSearch.hitLen === 9, String(aaSearch.hitLen));
  check('AA 帧标签非空（+1..-3）', aaSearch.frames.length > 0 && aaSearch.frames.some((f) => f !== null), JSON.stringify(aaSearch.frames));
  check('AA 反向帧也可命中（GEE 跨 -2/-1）', await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const { aaFindAll } = await import('/src/core/search.ts');
    const { useDocStore } = await import('/src/store/docStore.ts');
    const seq = useDocStore.getState().current.sequence;
    return aaFindAll(seq, 'GEE').hits.some((h) => (h.frame ?? '').startsWith('-'));
  }));
  // AA 模式 SearchBar UI（含分段控件与帧显示）
  await page.evaluate(() =>
    import('/src/store/uiStore.ts').then(({ useUiStore }) => {
      const ui = useUiStore.getState();
      ui.setSearchQuery('MKT');
    }),
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOT('search-aa.png') });

  // ------------------------------------------------------------------
  // 7) 搜索：标签模式「EGFP」
  // ------------------------------------------------------------------
  const labelSearch = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const ui = useUiStore.getState();
    ui.setSearchMode('label');
    ui.setSearchQuery('EGFP');
    const s = useUiStore.getState().search;
    return { mode: s.mode, labelHits: s.labelHits, hits: s.hits };
  });
  check('标签 EGFP 结果列表非空', labelSearch.labelHits.length > 0, JSON.stringify(labelSearch.labelHits.slice(0, 3)));
  // 标签模式 SearchBar UI（含结果列表）
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOT('search-label.png') });

  // 点击结果跳转：closeSearch + focusBase + highlight
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const s = useUiStore.getState().search;
    if (s.labelHits.length === 0) throw new Error('no label hits');
    const hit = s.labelHits[0];
    // 直接走 UI 点击路径的第一条结果
    const row = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(hit.name));
    if (row) row.click();
  });
  await page.waitForTimeout(400);
  const jumped = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    return {
      searchOpen: useUiStore.getState().search.open,
      focusBase: useUiStore.getState().focusBase,
      highlight: useUiStore.getState().highlightRange,
      source: useUiStore.getState().highlightSource,
    };
  });
  check('标签点击跳转（关闭搜索 + focusBase + 高亮 search）',
    jumped.searchOpen === false && jumped.focusBase !== null && jumped.source === 'search',
    JSON.stringify(jumped));

  // ------------------------------------------------------------------
  // 8) 回归：DNA 精确匹配行为不变（GAATTC 在 pGP-EGFP 唯一，1-based 641）
  // ------------------------------------------------------------------
  const exact = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const ui = useUiStore.getState();
    ui.setSearchMode('dna');
    ui.setSearchQuery('GAATTC');
    return useUiStore.getState().search.hits;
  });
  check('回归：GAATTC 唯一命中 0-based 640', exact.length === 1 && exact[0] === 640, JSON.stringify(exact));

  // 浏览器 console 错误检查
} catch (err) {
  check('脚本执行无异常', false, String(err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n===== ${results.length - failed.length}/${results.length} checks passed =====`);
process.exit(failed.length === 0 ? 0 : 1);

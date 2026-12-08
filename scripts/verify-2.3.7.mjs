/** 2.3.7 界面冒烟：在线深度注释入口、i 说明、pLannotate CSV 导入、内置公共特征库。 */
import fs from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const URL_BASE = 'http://localhost:5205/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const HIS = 'CACCATCACCATCACCATCACCATCACCAT';
const T7 = 'TAATACGACTCACTATAGGG';
const FLAG = 'GACTACAAAGACGATGACGACAAG';
const PAD = 20;
const HIS_START = PAD;
const T7_START = HIS_START + HIS.length + PAD;
const FLAG_START = T7_START + T7.length + PAD;
const rc = (s) =>
  s
    .split('')
    .reverse()
    .map((b) => ({ A: 'T', T: 'A', C: 'G', G: 'C' })[b])
    .join('');
const SEQ = `${'G'.repeat(PAD)}${HIS}${'A'.repeat(PAD)}${T7}${'A'.repeat(PAD)}${FLAG}${'C'.repeat(PAD)}`;

const header =
  'sseqid,start location,end location,strand,percent identity,full length of feature in db,length of found feature,percent match length,fragment,database,Feature,Type,Description,sequence';
const rows = [
  `p,${HIS_START},${HIS_START + HIS.length},1,100,${HIS.length},${HIS.length},100,False,featuredb,10xHis,CDS,"10xHis affinity tag, used for detection",${HIS}`,
  `p,${T7_START},${T7_START + T7.length},1,100,${T7.length},${T7.length},100,False,featuredb,T7 promoter,promoter,T7 promoter,${T7}`,
  `p,${FLAG_START},${FLAG_START + FLAG.length},-1,100,${FLAG.length},${FLAG.length},100,False,featuredb,FLAG,CDS,FLAG tag,${rc(FLAG)}`,
  `p,900,920,1,100,20,20,100,False,featuredb,outside,misc_feature,out of range,${'A'.repeat(20)}`,
  `p,${HIS_START},${HIS_START + HIS.length},1,100,${HIS.length},${HIS.length},100,False,featuredb,10xHis,CDS,"10xHis affinity tag, used for detection",${HIS}`,
  `p,${T7_START},${T7_START + T7.length},1,100,${T7.length},${T7.length},100,False,featuredb,mismatch,promoter,wrong sequence,${'C'.repeat(T7.length)}`,
  // 序列 100% 一致但 percent identity 只有 99%：不应默认勾选
  `p,${HIS_START + HIS.length},${T7_START},1,99,${PAD},${PAD},100,False,featuredb,low identity,misc_feature,exact but 99% identity,${'A'.repeat(PAD)}`,
];
const csvPath = path.resolve('..', '_tmp', 'plannotate-e2e.csv');
fs.writeFileSync(csvPath, `\uFEFF${header}\n${rows.join('\n')}\n`, 'utf8');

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
    await useDocStore.getState().createSequenceDoc('plannotate-e2e', sequence, 'linear');
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('analyze');
  }, SEQ);
  await page.waitForTimeout(600);

  // 1. 入口卡片
  const card = page.getByText('在线深度注释（pLannotate）', { exact: false }).first();
  check('工具页存在 pLannotate 入口卡片', (await card.count()) > 0);
  await card.click();
  await page.waitForTimeout(400);
  check('进入在线深度注释页', (await page.getByText('pLannotate 在线深度注释').count()) > 0);

  // 2. i 图标与说明
  const infoButton = page.getByRole('button', { name: '使用说明' }).first();
  check('存在 i 图标', (await infoButton.count()) > 0);
  await infoButton.click();
  await page.waitForTimeout(300);
  const dialogText = await page.locator('[role="dialog"]').innerText();
  check('说明弹窗包含分步用法', dialogText.includes('Linear plasmid annotation'));
  check('说明弹窗包含详细注释提示', dialogText.includes('Detailed plasmid annotation'));
  await page.getByRole('button', { name: '关闭' }).click();
  await page.waitForTimeout(250);

  // 3. 导入 CSV（4 条可预览：3 条 100% + 1 条 identity 99%；3 条跳过）
  await page.locator('input[type=file][accept*="csv"]').setInputFiles(csvPath);
  await page.locator('[role="dialog"]').filter({ hasText: '从 pLannotate 导入' }).waitFor({ timeout: 5000 });
  check('CSV 预览弹窗打开', true);
  const checkboxes = page.locator('[role="dialog"] input[type="checkbox"]');
  const totalBoxes = await checkboxes.count();
  const checkedBoxes = await page.locator('[role="dialog"] input[type="checkbox"]:checked').count();
  check('预览条目数正确（4 条）', totalBoxes === 4, `boxes=${totalBoxes}`);
  check('默认只勾选 100% 一致的 3 条', checkedBoxes === 3, `checked=${checkedBoxes}`);
  const previewText = await page.locator('[role="dialog"]').innerText();
  check('汇总显示 100% 一致数量', previewText.includes('3 条 100% 一致'), previewText.split('\n')[1]);
  check('提示已跳过 3 条', previewText.includes('已跳过 3 条'));
  check('序列差异超过 5% 的条目未进入预览', !previewText.includes('mismatch') && !previewText.includes('序列不一致'));
  check('不再显示 Identity，保留 percent match length', !previewText.includes('Identity ') && previewText.includes('Match length 100%'));
  check('非 100% 条目显示实际百分比', previewText.includes('99%') && !previewText.includes('非 100%'));

  await page.getByRole('button', { name: /导入（3）/ }).click();
  await page.waitForTimeout(600);
  const features = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    return useDocStore.getState().current?.features.map((feature) => ({
      name: feature.name,
      type: feature.type,
      start: feature.start,
      end: feature.end,
      strand: feature.strand,
      note: feature.note ?? '',
    }));
  });
  check('导入后写入 3 个标注', features !== undefined && features.length === 3, JSON.stringify(features));
  const his = features?.find((feature) => feature.name === '10xHis');
  const t7 = features?.find((feature) => feature.name === 'T7 promoter');
  const flag = features?.find((feature) => feature.name === 'FLAG');
  check(
    '10xHis 坐标 / 类型 / 链正确',
    his !== undefined && his.start === HIS_START && his.end === HIS_START + HIS.length && his.type === 'tag' && his.strand === 1,
    JSON.stringify(his),
  );
  check(
    'T7 promoter 坐标 / 类型正确',
    t7 !== undefined && t7.start === T7_START && t7.end === T7_START + T7.length && t7.type === 'promoter',
    JSON.stringify(t7),
  );
  check(
    '反向 FLAG 坐标 / 链正确',
    flag !== undefined && flag.start === FLAG_START && flag.end === FLAG_START + FLAG.length && flag.strand === -1,
    JSON.stringify(flag),
  );
  check('注释说明含 pLannotate 来源', (his?.note ?? '').includes('pLannotate'), his?.note ?? '');

  // 4. 重复导入：同名注释被跳过，只剩 identity 99% 的候选
  await page.locator('input[type=file][accept*="csv"]').setInputFiles(csvPath);
  await page.locator('[role="dialog"]').filter({ hasText: '从 pLannotate 导入' }).waitFor({ timeout: 5000 });
  const secondText = await page.locator('[role="dialog"]').innerText();
  check('重复导入只保留 1 条候选', secondText.includes('共 1 条可导入'), secondText.split('\n').slice(0, 3).join(' / '));
  check('重复导入跳过 6 条', secondText.includes('已跳过 6 条'));
  check('导入按钮在 0 选中时禁用', await page.getByRole('button', { name: /导入（0）/ }).isDisabled());
  await page.getByRole('button', { name: '取消' }).click();
  await page.waitForTimeout(250);

  // 5. 内置公共特征库：10xHis 可被自动注释命中，库总量正确
  const auto = await page.evaluate(async (sequence) => {
    const { findAutoAnnotationCandidates } = await import('/src/core/autoAnnotate.ts');
    const { BUILTIN_FEATURE_LIBRARY } = await import('/src/data/featureLibrary.ts');
    const found = findAutoAnnotationCandidates({
      sequence,
      topology: 'linear',
      features: [],
      entries: BUILTIN_FEATURE_LIBRARY,
    });
    return {
      librarySize: BUILTIN_FEATURE_LIBRARY.length,
      hits: found
        .filter((hit) => hit.name === '10xHis')
        .map((hit) => ({ start: hit.start, end: hit.end, type: hit.type, strand: hit.strand })),
    };
  }, SEQ);
  check('内置库已扩充到 1383 条', auto.librarySize === 1383, `size=${auto.librarySize}`);
  check(
    '公共库 10xHis 命中且类型为 tag',
    auto.hits.some((hit) => hit.start === HIS_START && hit.end === HIS_START + 30 && hit.type === 'tag'),
    JSON.stringify(auto.hits),
  );

  // 6. 标签管理：无加载更多，搜索可定位
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().goSubPage('settings');
  });
  await page.waitForTimeout(500);
  await page.getByText('自动注释标签管理').first().click();
  await page.waitForTimeout(800);
  const sheetBefore = await page.locator('body').innerText();
  check('标签管理不再显示加载更多', !sheetBefore.includes('加载更多'));
  check(
    '标签管理搜索框显示总数',
    (await page.locator('input[placeholder*="共 1383 条"]').count()) > 0,
  );
  await page.getByPlaceholder(/搜索标签名称/).fill('10xHis');
  await page.waitForTimeout(500);
  const sheetAfter = await page.locator('body').innerText();
  check('搜索 10xHis 能命中', sheetAfter.includes('10xHis'));
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  process.exitCode = 1;
}

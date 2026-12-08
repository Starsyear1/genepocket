/** 2.4.1 界面验证：单 i 图标、链接优先导入、实际百分比标签、隐藏 Identity。 */
import { chromium } from 'playwright-core';

const URL_BASE = 'http://localhost:5205/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const HIS = 'CACCATCACCATCACCATCACCATCACCAT';
const PAD = 20;
const LOW = 'A'.repeat(20);
const HIS_START = PAD;
const LOW_START = HIS_START + HIS.length + PAD;
const SEQ = `${'G'.repeat(PAD)}${HIS}${'A'.repeat(PAD)}${LOW}${'C'.repeat(PAD)}`;

const header =
  'sseqid,start location,end location,strand,percent identity,full length of feature in db,length of found feature,percent match length,fragment,database,Feature,Type,Description,sequence';
const rows = [
  `p,${HIS_START},${HIS_START + HIS.length},1,100,${HIS.length},${HIS.length},100,False,featuredb,10xHis,CDS,"10xHis affinity tag",${HIS}`,
  `p,${LOW_START},${LOW_START + LOW.length},1,99,${LOW.length},${LOW.length},100,False,featuredb,low identity,misc_feature,identity 99 only,${LOW}`,
];
const csv = `${header}\n${rows.join('\n')}\n`;
const link = `data:text/plain;base64,${Buffer.from(csv, 'utf8').toString('base64')}`;

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
};

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('[console.error]', msg.text());
  });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.evaluate(async (sequence) => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    await useDocStore.getState().createSequenceDoc('link-2.4.1', sequence, 'linear');
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('analyze');
  }, SEQ);
  await page.waitForTimeout(500);
  await page.getByText('在线深度注释（pLannotate）', { exact: false }).first().click();
  await page.waitForTimeout(400);

  check('只剩右上角 1 个 i 图标', (await page.getByRole('button', { name: '使用说明' }).count()) === 1);
  const pageText = await page.locator('body').innerText();
  check('底部说明块已移除', !pageText.includes('本应用不内置 pLannotate'));
  check('CSV 为次要选项', pageText.includes('或选择已下载的 CSV 文件'));

  const field = page.locator('input[aria-label="下载链接"]');
  await field.fill(link);
  const importLinkButton = page.getByRole('button', { name: '导入链接' });
  const contained = await importLinkButton.evaluate((el) => el.className.includes('MuiButton-contained'));
  check('导入链接为主按钮', contained);

  await importLinkButton.click();
  const dialog = page.locator('[role="dialog"]').filter({ hasText: '从 pLannotate 导入' });
  await dialog.waitFor({ timeout: 5000 });
  const text = await dialog.innerText();
  check('不再显示 Identity', !text.includes('Identity '));
  check('保留 percent match length', text.includes('Match 100%'));
  const detailStyle = await dialog
    .locator('p')
    .filter({ hasText: 'Match 100%' })
    .first()
    .evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        whiteSpace: style.whiteSpace,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
    });
  check(
    '匹配信息完整显示不再省略号截断',
    detailStyle.whiteSpace !== 'nowrap' &&
      detailStyle.scrollWidth <= detailStyle.clientWidth + 1 &&
      detailStyle.scrollHeight <= detailStyle.clientHeight + 1,
    JSON.stringify(detailStyle),
  );
  check('非 100% 显示实际百分比', text.includes('99%') && !text.includes('非 100%'), text.split('\n').slice(0, 3).join(' / '));
  const checked = await dialog.locator('input[type="checkbox"]:checked').count();
  check('默认只勾选 100% 条目', checked === 1, `checked=${checked}`);

  await page.getByRole('button', { name: /导入（1）/ }).click();
  await page.waitForTimeout(500);
  const features = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    return useDocStore.getState().current?.features.map((f) => f.name);
  });
  check('导入 10xHis 成功', features?.length === 1 && features[0] === '10xHis', JSON.stringify(features));

  // 截断的链接给出明确提示
  await page.waitForTimeout(2400);
  await field.fill(link.slice(0, link.length - 3));
  await page.getByRole('button', { name: '导入链接' }).click();
  await page.waitForTimeout(250);
  const toast = await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    return useUiStore.getState().toast.message;
  });
  check('截断链接提示不完整', toast.includes('链接不完整'), toast);

  // CDS 导入：把外侧终止密码子纳入区间，并默认显示氨基酸（抗性基因类型也能翻译）
  const stopDoc = `GGGGGGGGGGGGGGGGGGGGATGGCTTGA${'A'.repeat(40)}`;
  const stopCsv = `${header}\nstop,20,26,1,100,6,6,100,False,featuredb,ApmR,CDS,ampicillin resistance,ATGGCT\n`;
  const stopLink = `data:text/plain;base64,${Buffer.from(stopCsv, 'utf8').toString('base64')}`;
  await page.evaluate(async (sequence) => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    await useDocStore.getState().createSequenceDoc('stop-codon-e2e', sequence, 'linear');
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('analyze');
    useUiStore.getState().goSubPage('plannotate');
  }, stopDoc);
  await page.waitForTimeout(500);
  await field.fill(stopLink);
  await page.getByRole('button', { name: '导入链接' }).click();
  await dialog.waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: /导入（1）/ }).click();
  await page.waitForTimeout(400);
  const stopFeature = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    const feature = useDocStore.getState().current?.features[0];
    return feature === undefined
      ? null
      : {
          start: feature.start,
          end: feature.end,
          type: feature.type,
          showTranslation: feature.showTranslation,
        };
  });
  check(
    '终止密码子纳入注释区间',
    stopFeature?.start === 20 && stopFeature.end === 29,
    JSON.stringify(stopFeature),
  );
  check('抗性 CDS 默认显示翻译', stopFeature?.showTranslation === true, JSON.stringify(stopFeature));
  const codonAa = await page.evaluate(async () => {
    const { useDocStore } = await import('/src/store/docStore.ts');
    const { buildFeatureCodonMap } = await import('/src/core/codonUsage.ts');
    const doc = useDocStore.getState().current;
    return doc === null ? null : Array.from(buildFeatureCodonMap(doc).entries());
  });
  check(
    '翻译包含终止符 *',
    codonAa !== null && codonAa.some(([pos, aa]) => pos === 26 && aa === '*'),
    JSON.stringify(codonAa),
  );
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) process.exitCode = 1;

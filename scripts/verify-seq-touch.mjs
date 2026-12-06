/**
 * 序列页触摸自动化验收（playwright-core + 本机 Edge，hasTouch 真触摸）。
 *
 * 覆盖本轮 6 条反馈：
 *   1a 块间留白压缩（gpRowHeight=169 / 分隔线 7px）
 *   1b 概览轨不显示酶切信息（无 ▼，特征箭头仍在）
 *   1c 坐标数字与刻度线不重叠（数字 bottom ≤ 横线 top）
 *   1d 32px 字号不横向裁切（scrollWidth ≤ clientWidth，每行 10bp 全可见）
 *   1e 8px / 30px 档 AA chip 与密码子逐像素重合（截图留证）
 *    2 tap 酶名 → enzymeQuick 卡 + 识别序列框选；双击 → 酶详情浮层
 *   3a tap 特征条 → 框选特征范围；长按 → featureEditor；tap AA chip → 框选 3bp
 *    6 触摸拖选 20bp → 选区内长按 → 菜单出现且选区保持 → 添加标注预填范围
 *
 * 用法：node scripts/verify-seq-touch.mjs [devServerUrl]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const URL_BASE = process.argv[2] ?? 'http://localhost:5201/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT_DIR = 'scripts/verify-seq-out';
mkdirSync(OUT_DIR, { recursive: true });

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  const gb = readGb();
  await page.evaluate(async (text) => {
    const bytes = new TextEncoder().encode(text);
    const { useDocStore } = await import('/src/store/docStore.ts');
    const outcome = await useDocStore.getState().importBytes(bytes, 'pgm1190-stvacp3-cdd3.gb');
    if (outcome.kind !== 'doc') {
      throw new Error(`import failed: ${outcome.kind}`);
    }
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('seq');
    useUiStore.getState().setSeqView({ showTranslation: true, fontSizePx: 14 });
  }, gb);
  await page.waitForTimeout(900);

  const sel = () =>
    page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      return useUiStore.getState().selection?.range ?? null;
    });
  const overlayId = () =>
    page.evaluate(async () => {
      const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
      return useGpOverlayStore.getState().id;
    });
  const closeOverlay = () =>
    page.evaluate(async () => {
      const { useGpOverlayStore } = await import('/src/store/gpOverlayStore.ts');
      useGpOverlayStore.getState().close();
    });

  const clearSelection = () =>
    page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      useUiStore.getState().setSelection(null);
    });

  /** 滚动序列区使 base 700（首个 CDS 起点）附近可见 */
  const scrollToBase = (base) =>
    page.evaluate(async (b) => {
      const { computeSeqLayout } = await import('/src/core/geometry.ts');
      const { gpRowHeight, GP_FEATURE_LANES } = await import('/src/ui/seq/seqMetrics.ts');
      const { useUiStore } = await import('/src/store/uiStore.ts');
      const sv = useUiStore.getState().settings.seqView;
      const layout = computeSeqLayout({
        containerWidth: 374, viewportHeight: 600, fontSizePx: sv.fontSizePx,
        seqLength: 7603, mode: sv.mode,
      });
      const rh = gpRowHeight(GP_FEATURE_LANES);
      const scroller = document.querySelector('.gp-no-scrollbar');
      scroller.scrollTop = Math.max(0, Math.floor(b / layout.basesPerLine) * rh - rh);
    }, base);

  async function touchStart(x, y) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
  }
  async function touchMove(x, y) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
  }
  async function touchEnd() {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  // ---- 页内通用探针：SeqLine 行 / 碱基 / chip / 特征条 / 刻度 ----
  const probe = () =>
    page.evaluate(() => {
      const rect = (el) => el.getBoundingClientRect();
      const rows = [...document.querySelectorAll('div')].filter((d) => {
        const s = getComputedStyle(d);
        return (
          s.position === 'absolute' &&
          Math.abs(parseFloat(s.height) - 169) < 1.5 &&
          d.querySelector('span[role="button"][title]') !== null ||
          (s.position === 'absolute' && Math.abs(parseFloat(s.height) - 169) < 1.5 && s.width !== 'auto' && parseFloat(s.width) > 100)
        );
      });
      const rowEls = [...document.querySelectorAll('div')].filter((d) => {
        const s = getComputedStyle(d);
        return s.position === 'absolute' && Math.abs(parseFloat(s.height) - 169) < 1.5;
      });
      const bases = [];
      const chips = [];
      const enzSpans = [];
      const featureBars = [];
      const lines = [];
      const numbers = [];
      for (const row of rowEls) {
        const rowTop = rect(row).top;
        const strandBand = { top: rowTop, bottom: rowTop + 24 };
        for (const el of row.querySelectorAll('span')) {
          const s = getComputedStyle(el);
          const r = rect(el);
          if (r.width === 0 || r.height === 0) continue;
          const text = el.textContent ?? '';
          if (text.length === 1 && /[acgtn]/.test(text) && s.display === 'inline-block') {
            if (r.top >= strandBand.top && r.top < strandBand.bottom) {
              bases.push({ left: r.left, right: r.right, top: r.top, width: r.width, text });
            }
          }
          if (el.getAttribute('role') === 'button') {
            if (el.getAttribute('title') !== null && (el.getAttribute('title').length === 1 || el.getAttribute('title') === 'Stop')) {
              chips.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, title: el.getAttribute('title') });
            } else if (el.getAttribute('title') === null && s.color === 'rgb(208, 52, 44)') {
              enzSpans.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, text });
            }
          }
        }
        for (const el of row.querySelectorAll('div[role="button"]')) {
          const r = rect(el);
          if (r.width > 0) {
            featureBars.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, name: el.getAttribute('title') ?? '' });
          }
        }
        for (const el of row.querySelectorAll('div,span')) {
          const s = getComputedStyle(el);
          const r = rect(el);
          if (Math.abs(r.height - 1) < 0.4 && s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.position === 'absolute') {
            lines.push({ top: r.top, left: r.left, right: r.right });
          }
          if (Math.abs(parseFloat(s.fontSize) - 9) < 0.6 && /^\d+$/.test((el.textContent ?? '').trim()) && s.position === 'absolute') {
            numbers.push({ top: r.top, bottom: r.bottom, left: r.left, value: (el.textContent ?? '').trim() });
          }
        }
      }
      return { rowEls: rowEls.length, bases, chips, enzSpans, featureBars, lines, numbers };
    });

  const viewport = page.viewportSize();

  // ================= 1a 块间留白压缩 =================
  const rowHeight = await page.evaluate(async () => {
    const m = await import('/src/ui/seq/seqMetrics.ts');
    return m.gpRowHeight(m.GP_FEATURE_LANES);
  });
  check('1a gpRowHeight=169', rowHeight === 169, `gpRowHeight=${rowHeight}`);
  const sepH = await page.evaluate(() => {
    const { useDocStore } = { };
    void useDocStore;
    const seps = [...document.querySelectorAll('div')].filter((d) => {
      const s = getComputedStyle(d);
      return Math.abs(parseFloat(s.height) - 7) < 0.5 && s.borderTopWidth === '1px';
    });
    return seps.length;
  });
  check('1a 分隔线块高 7px（1px 线 + 6px 留白）', sepH > 0, `count=${sepH}`);

  // ================= 1b 概览轨无酶切信息 =================
  const overview = await page.evaluate(() => {
    const track = [...document.querySelectorAll('div')].find((d) => {
      const s = getComputedStyle(d);
      return s.position === 'sticky' && Math.abs(parseFloat(s.height) - 64) < 1;
    });
    if (track === undefined) return null;
    const arrows = [...track.querySelectorAll('div')].filter((d) =>
      (getComputedStyle(d).clipPath ?? '').includes('polygon'),
    ).length;
    const triangles = [...track.querySelectorAll('*')].filter(
      (el) => (el.textContent ?? '').trim() === '▼',
    ).length;
    return { arrows, triangles };
  });
  check(
    '1b 概览轨无 ▼ 且特征箭头仍在',
    overview !== null && overview.triangles === 0 && overview.arrows > 0,
    `arrows=${overview?.arrows} triangles=${overview?.triangles}`,
  );

  // ================= 1c 数字与刻度线不重叠 =================
  {
    const p = await probe();
    // 逐对取「数字 bottom → 其所在行横线 top」的最小间距
    let minGap = Infinity;
    let pairs = 0;
    for (const n of p.numbers) {
      const line = p.lines
        .filter((l) => l.top >= n.bottom)
        .sort((x, y) => x.top - y.top)[0];
      if (line !== undefined && line.top - n.bottom < 200) {
        pairs += 1;
        minGap = Math.min(minGap, line.top - n.bottom);
      }
    }
    check(
      '1c 数字与横线间距 ≥ 4px',
      pairs > 0 && minGap >= 4,
      `minGap=${minGap === Infinity ? 'NA' : minGap.toFixed(1)}px pairs=${pairs} numbers=${p.numbers.length}`,
    );
  }

  // ================= 1d 32px 字号不裁切 =================
  {
    await page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      useUiStore.getState().setSeqView({ fontSizePx: 32 });
    });
    await page.waitForTimeout(700);
    const d = await page.evaluate(() => {
      const scroller = document.querySelector('.gp-no-scrollbar');
      const bases = [...document.querySelectorAll('span')].filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (
          s.display === 'inline-block' &&
          (el.textContent ?? '').length === 1 &&
          /[acgtn]/.test(el.textContent ?? '') &&
          r.width > 0
        );
      });
      const firstTop = bases.length > 0 ? Math.min(...bases.map((b) => b.getBoundingClientRect().top)) : 0;
      const firstRow = bases.filter((b) => Math.abs(b.getBoundingClientRect().top - firstTop) < 2);
      return {
        scrollW: scroller?.scrollWidth ?? -1,
        clientW: scroller?.clientWidth ?? -1,
        firstRowCount: firstRow.length,
        maxRight: Math.max(...firstRow.map((b) => b.getBoundingClientRect().right)),
      };
    });
    check(
      '1d 32px 无横向裁切（scrollWidth ≤ clientWidth）',
      d.scrollW <= d.clientW + 1,
      `scrollW=${d.scrollW} clientW=${d.clientW}`,
    );
    check(
      '1d 32px 每行 10bp 且右缘在视口内',
      d.firstRowCount === 10 && d.maxRight <= viewport.width + 1,
      `count=${d.firstRowCount} maxRight=${d.maxRight.toFixed(1)}`,
    );
    await page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      useUiStore.getState().setSeqView({ fontSizePx: 14 });
    });
    await page.waitForTimeout(600);
  }

  // ================= 1e chip 与密码子逐像素重合（8px / 30px） =================
  async function chipAlignment(fontSize) {
    await page.evaluate(async (fs) => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      useUiStore.getState().setSeqView({ fontSizePx: fs });
    }, fontSize);
    await page.waitForTimeout(700);
    await scrollToBase(710);
    await page.waitForTimeout(500);
    const p = await probe();
    if (p.chips.length === 0 || p.bases.length === 0) {
      return { pass: false, detail: `chips=${p.chips.length} bases=${p.bases.length}` };
    }
    const charW = p.bases[0].width;
    let maxLeftErr = 0;
    let maxRightErr = 0;
    for (const chip of p.chips) {
      let nearest = null;
      for (const b of p.bases) {
        const err = Math.abs(b.left - chip.left);
        if (nearest === null || err < nearest.err) {
          nearest = { err, b };
        }
      }
      maxLeftErr = Math.max(maxLeftErr, nearest.err);
      const rightTarget = nearest.b.left + 3 * charW;
      maxRightErr = Math.max(maxRightErr, Math.abs(chip.right - rightTarget));
    }
    await page.screenshot({ path: `${OUT_DIR}/chip-align-${fontSize}px.png` });
    const pass = maxLeftErr <= 1.0 && maxRightErr <= 1.5;
    return {
      pass,
      detail: `fs=${fontSize} chips=${p.chips.length} charW=${charW} maxLeftErr=${maxLeftErr.toFixed(2)} maxRightErr=${maxRightErr.toFixed(2)}`,
    };
  }
  {
    const a = await chipAlignment(8);
    check('1e 8px chip 与密码子重合', a.pass, a.detail);
    const b = await chipAlignment(30);
    check('1e 30px chip 与密码子重合', b.pass, b.detail);
    await page.evaluate(async () => {
      const { useUiStore } = await import('/src/store/uiStore.ts');
      useUiStore.getState().setSeqView({ fontSizePx: 14 });
    });
    await page.waitForTimeout(600);
  }

  // ================= 2 tap 酶名 → enzymeQuick；双击 → 详情 =================
  {
    await clearSelection();
    await page.waitForTimeout(200);
    // 滚动到有酶名的位置
    let enz = null;
    for (let attempt = 0; attempt < 6 && enz === null; attempt += 1) {
      const p = await probe();
      enz = p.enzSpans.find((s) => s.top > 90 && s.bottom < viewport.height - 60) ?? null;
      if (enz === null) {
        await page.evaluate(() => {
          const scroller = document.querySelector('.gp-no-scrollbar');
          scroller.scrollTop += 400;
        });
        await page.waitForTimeout(350);
      }
    }
    check('2 视口内找到酶名标注', enz !== null, enz === null ? 'none visible' : enz.text);

    if (enz !== null) {
      const cx = (enz.left + enz.right) / 2;
      const cy = (enz.top + enz.bottom) / 2;
      await page.touchscreen.tap(cx, cy);
      await page.waitForTimeout(450);
      const bodyText = await page.evaluate(() => document.body.textContent ?? '');
      const oid = await overlayId();
      const s = await sel();
      check(
        '2 tap 酶名 → enzymeQuick 卡（个位点 + 识别序列）',
        oid === 'enzymeQuick' && bodyText.includes('个位点') && bodyText.includes('识别序列'),
        `overlay=${oid}`,
      );
      check('2 tap 酶名 → 识别序列被框选（≥4bp）', s !== null && s.end - s.start >= 4, `range=${JSON.stringify(s)}`);
      await closeOverlay();
      await clearSelection(); // 信息泡会浮在酶名上方，挡住双击的第二击
      await page.waitForTimeout(200);

      // 双击：两次快速 tap（<300ms）
      await page.touchscreen.tap(cx, cy);
      await page.waitForTimeout(80);
      await page.touchscreen.tap(cx, cy);
      await page.waitForTimeout(700);
      const bodyText2 = await page.evaluate(() => document.body.textContent ?? '');
      const oid2 = await overlayId();
      check(
        '2 双击酶名 → 酶详情浮层',
        oid2 === 'enzyme' && bodyText2.includes('限制性内切酶信息'),
        `overlay=${oid2}`,
      );
      await closeOverlay();
      await page.waitForTimeout(200);
    }
  }

  // ================= 3a tap 特征条 → 框选；长按 → featureEditor；tap AA chip =================
  {
    let bar = null;
    for (let attempt = 0; attempt < 6 && bar === null; attempt += 1) {
      const p = await probe();
      bar = p.featureBars.find((b) => b.top > 90 && b.bottom < viewport.height - 60) ?? null;
      if (bar === null) {
        await page.evaluate(() => {
          const scroller = document.querySelector('.gp-no-scrollbar');
          scroller.scrollTop += 400;
        });
        await page.waitForTimeout(350);
      }
    }
    check('3a 视口内找到特征条', bar !== null, bar === null ? 'none' : bar.name);

    if (bar !== null) {
      const cx = (bar.left + bar.right) / 2;
      const cy = (bar.top + bar.bottom) / 2;
      await page.touchscreen.tap(cx, cy);
      await page.waitForTimeout(400);
      const s = await sel();
      const oid = await overlayId();
      const matched = await page.evaluate(async (range) => {
        const { useDocStore } = await import('/src/store/docStore.ts');
        const doc = useDocStore.getState().current;
        return doc.features.some((f) => f.start === range.start && f.end === range.end);
      }, s);
      check(
        '3a tap 特征条 → 框选该特征范围（不开编辑器）',
        oid === null && s !== null && matched,
        `overlay=${oid} range=${JSON.stringify(s)} matched=${matched}`,
      );
      await closeOverlay();
      await page.waitForTimeout(200);

      // 长按 500ms（CDP 真触摸按住）
      await touchStart(cx, cy);
      await page.waitForTimeout(700);
      await touchEnd();
      await page.waitForTimeout(450);
      const oidLong = await overlayId();
      const bodyText = await page.evaluate(() => document.body.textContent ?? '');
      check(
        '3a 长按特征条 → featureEditor',
        oidLong === 'featureEditor' && bodyText.includes('标注'),
        `overlay=${oidLong}`,
      );
      await closeOverlay();
      await page.waitForTimeout(250);
    }

    // tap AA chip → 框选密码子 3bp（先滚到 CDS 区域才有 chip）
    let chip = null;
    await scrollToBase(710);
    await page.waitForTimeout(400);
    for (let attempt = 0; attempt < 6 && chip === null; attempt += 1) {
      const p = await probe();
      chip = p.chips.find((c) => c.top > 90 && c.bottom < viewport.height - 60) ?? null;
      if (chip === null) {
        await page.evaluate(() => {
          const scroller = document.querySelector('.gp-no-scrollbar');
          scroller.scrollTop += 400;
        });
        await page.waitForTimeout(350);
      }
    }
    if (chip !== null) {
      await page.touchscreen.tap((chip.left + chip.right) / 2, (chip.top + chip.bottom) / 2);
      await page.waitForTimeout(400);
      const s = await sel();
      check(
        '3a tap AA chip → 框选密码子 3bp',
        s !== null && s.end - s.start === 3,
        `chip=${chip.title} range=${JSON.stringify(s)}`,
      );
      await closeOverlay();
    } else {
      check('3a tap AA chip → 框选密码子 3bp', false, 'no chip visible');
    }
  }

  // ================= 6 拖选 20bp → 选区内长按保持 → 添加标注预填 =================
  {
    await clearSelection();
    await page.waitForTimeout(200);
    // 滚回顶部找第一行正向链碱基
    await page.evaluate(() => {
      const scroller = document.querySelector('.gp-no-scrollbar');
      scroller.scrollTop = 0;
    });
    await page.waitForTimeout(500);
    const p = await probe();
    const rowBases = p.bases;
    check('6 首行碱基可定位', rowBases.length >= 26, `bases=${rowBases.length}`);
    if (rowBases.length >= 26) {
      // 同一行内排序（先按 top 分行，取第一行的碱基）
      const firstTop = Math.min(...rowBases.map((x) => x.top));
      const ordered = rowBases
        .filter((x) => x.top <= firstTop + 2)
        .sort((x, y) => x.left - y.left);
      const a = ordered[6];
      const b = ordered[Math.min(26, ordered.length - 1)];
      const ax = (a.left + a.right) / 2;
      const bx = (b.left + b.right) / 2;
      const y = a.top + 10; // probe 未收集 bottom，碱基带高约 20px 取上半
      console.log(`[drag] ax=${ax.toFixed(1)} bx=${bx.toFixed(1)} y=${y.toFixed(1)} aText=${a.text} bText=${b.text}`);
      await touchStart(ax, y);
      await touchMove((ax + bx) / 2, y);
      await touchMove(bx, y);
      await touchEnd();
      await page.waitForTimeout(400);
      const dragSel = await sel();
      check(
        '6 触摸拖选 ≈20bp',
        dragSel !== null && dragSel.end - dragSel.start >= 15 && dragSel.end - dragSel.start <= 30,
        `range=${JSON.stringify(dragSel)}`,
      );

      // 选区内长按
      const midX = (ax + bx) / 2;
      await touchStart(midX, y);
      await page.waitForTimeout(700);
      await touchEnd();
      await page.waitForTimeout(450);
      const oidMenu = await overlayId();
      const keepSel = await sel();
      const bodyText = await page.evaluate(() => document.body.textContent ?? '');
      const same =
        dragSel !== null &&
        keepSel !== null &&
        keepSel.start === dragSel.start &&
        keepSel.end === dragSel.end;
      check(
        '6 选区内长按 → 菜单出现且选区保持（非 1bp）',
        oidMenu === 'context' && same && keepSel.end - keepSel.start >= 15,
        `overlay=${oidMenu} range=${JSON.stringify(keepSel)}`,
      );
      check('6 菜单含「添加标注」', bodyText.includes('添加标注'), '');

      // 点「添加标注」→ featureEditor 预填拖选范围
      const addBtn = await page.evaluate(() => {
        const btn = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
          (el.textContent ?? '').includes('添加标注'),
        );
        if (btn === null) return null;
        const r = btn.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      });
      if (addBtn !== null) {
        await page.touchscreen.tap(addBtn.x, addBtn.y);
        await page.waitForTimeout(500);
        const oidEditor = await overlayId();
        const prefilled = await page.evaluate(async (range) => {
          const len = (await import('/src/store/docStore.ts')).useDocStore.getState().current.seqLength;
          const start1 = String((range.start % len) + 1);
          const end1 = String(range.end);
          const inputs = [...document.querySelectorAll('input')].map((i) => i.value);
          return {
            hasStart: inputs.includes(start1),
            hasEnd: inputs.includes(end1),
            start1,
            end1,
          };
        }, keepSel);
        check(
          '6 添加标注 → featureEditor 预填拖选范围',
          oidEditor === 'featureEditor' && prefilled.hasStart && prefilled.hasEnd,
          `overlay=${oidEditor} expect=${prefilled.start1}..${prefilled.end1}`,
        );
        await closeOverlay();
      } else {
        check('6 添加标注 → featureEditor 预填拖选范围', false, 'button not found');
      }
    }
  }

  await page.screenshot({ path: `${OUT_DIR}/final-390x844.png` });

  const failed = results.filter((r) => !r.pass);
  console.log(`\n=== ${results.length - failed.length}/${results.length} PASS ===`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}

function readGb() {
  // node 顶层不能直接用 readFileSync 引用？可以，顶部已 import
  return readFileSync('sample/pgm1190-stvacp3-cdd3.gb', 'utf8');
}

/**
 * 图谱标签零重叠验收实测（竖屏 390×844）。
 *
 * 导入 sample/pgm1190-stvacp3-cdd3.gb → 图谱页渲染后，取图谱 <svg> 内全部
 * text 节点的 getBoundingClientRect，两两求相交：允许 ≤1px 贴边误差，
 * 相交面积（dx>1 && dy>1）的对数必须 = 0。
 * 同时统计「引线穿过文字」的线段-矩形相交对数（同样要求 0）。
 *
 * 用法：node scripts/measure-label-overlap.mjs [devServerUrl]
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const URL_BASE = process.argv[2] ?? 'http://localhost:5199/';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });

  const gb = readFileSync('sample/pgm1190-stvacp3-cdd3.gb', 'utf8');
  await page.evaluate(async (text) => {
    const bytes = new TextEncoder().encode(text);
    const { useDocStore } = await import('/src/store/docStore.ts');
    const outcome = await useDocStore.getState().importBytes(bytes, 'pgm1190-stvacp3-cdd3.gb');
    if (outcome.kind !== 'doc') {
      throw new Error(`import failed: ${outcome.kind}`);
    }
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTab('map');
  }, gb);

  await page.waitForSelector('svg[aria-label="图谱"]', { timeout: 10_000 });
  await page.waitForTimeout(800);

  const data = await page.evaluate(() => {
    const svg = document.querySelector('svg[aria-label="图谱"]');
    if (svg === null) {
      throw new Error('map svg not found');
    }
    const svgRect = svg.getBoundingClientRect();
    const ox = svgRect.left;
    const oy = svgRect.top;
    const texts = [...svg.querySelectorAll('text')].map((t) => {
      const r = t.getBoundingClientRect();
      return { text: t.textContent ?? '', x1: r.left, y1: r.top, x2: r.right, y2: r.bottom };
    });
    const TOL = 1;
    let overlapPairs = 0;
    const worst = [];
    for (let i = 0; i < texts.length; i += 1) {
      for (let j = i + 1; j < texts.length; j += 1) {
        const a = texts[i];
        const b = texts[j];
        const dx = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
        const dy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        if (dx > TOL && dy > TOL) {
          overlapPairs += 1;
          worst.push(`${a.text} × ${b.text} (${dx.toFixed(1)}×${dy.toFixed(1)})`);
        }
      }
    }
    // 精确线段-矩形相交（与组件内布局算法同口径）
    const segIntersectsSeg = (ax, ay, bx, by, cx, cy, dx, dy) => {
      const cross = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
      const d1 = cross(cx, cy, dx, dy, ax, ay);
      const d2 = cross(cx, cy, dx, dy, bx, by);
      const d3 = cross(ax, ay, bx, by, cx, cy);
      const d4 = cross(ax, ay, bx, by, dx, dy);
      return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
    };
    const segCrossesRect = (x1, y1, x2, y2, r) => {
      // 零面积贴边（线段 bbox 与文字 bbox 无实质重叠）不算穿过
      const bxOverlap =
        Math.min(Math.max(x1, x2), r.x2) - Math.max(Math.min(x1, x2), r.x1) > 0.5;
      const byOverlap =
        Math.min(Math.max(y1, y2), r.y2) - Math.max(Math.min(y1, y2), r.y1) > 0.5;
      if (!bxOverlap || !byOverlap) return false;
      // 严格内含（边界相触不算）
      const inside = (x, y) => x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2;
      if (inside(x1, y1) || inside(x2, y2)) return true;
      return (
        segIntersectsSeg(x1, y1, x2, y2, r.x1, r.y1, r.x2, r.y1) ||
        segIntersectsSeg(x1, y1, x2, y2, r.x2, r.y1, r.x2, r.y2) ||
        segIntersectsSeg(x1, y1, x2, y2, r.x2, r.y2, r.x1, r.y2) ||
        segIntersectsSeg(x1, y1, x2, y2, r.x1, r.y2, r.x1, r.y1)
      );
    };
    // 收集所有引线段：<line>（酶名引线）+ <polyline>（特征名引线），
    // 坐标转换到页面坐标系（zoom=1 时 svg 内坐标平移即页面坐标）
    const segments = [];
    for (const l of svg.querySelectorAll('line')) {
      segments.push({
        x1: Number(l.getAttribute('x1')) + ox,
        y1: Number(l.getAttribute('y1')) + oy,
        x2: Number(l.getAttribute('x2')) + ox,
        y2: Number(l.getAttribute('y2')) + oy,
        kind: 'enzyme-leader',
      });
    }
    for (const pl of svg.querySelectorAll('polyline')) {
      const pts = (pl.getAttribute('points') ?? '')
        .trim()
        .split(/\s+/)
        .map((pair) => pair.split(',').map(Number));
      for (let i = 0; i + 1 < pts.length; i += 1) {
        segments.push({
          x1: pts[i][0] + ox,
          y1: pts[i][1] + oy,
          x2: pts[i + 1][0] + ox,
          y2: pts[i + 1][1] + oy,
          kind: 'feature-leader',
        });
      }
    }
    let leaderCrossText = 0;
    const crossDetail = [];
    for (const s of segments) {
      for (const t of texts) {
        if (segCrossesRect(s.x1, s.y1, s.x2, s.y2, t)) {
          leaderCrossText += 1;
          crossDetail.push(
            `${s.kind} × ${t.text} seg=(${s.x1.toFixed(1)},${s.y1.toFixed(1)}~${s.x2.toFixed(1)},${s.y2.toFixed(1)}) rect=(${t.x1.toFixed(1)},${t.y1.toFixed(1)}~${t.x2.toFixed(1)},${t.y2.toFixed(1)})`,
          );
        }
      }
    }
    return {
      textCount: texts.length,
      overlapPairs,
      worst: worst.slice(0, 10),
      segmentCount: segments.length,
      leaderCrossText,
      crossDetail: crossDetail.slice(0, 10),
    };
  });

  console.log('portrait 390x844, sample pgm1190-stvacp3-cdd3.gb');
  console.log(`text nodes        : ${data.textCount}`);
  console.log(`overlap pairs (>1px both dims): ${data.overlapPairs}`);
  if (data.worst.length > 0) {
    console.log('overlaps:', data.worst.join(' | '));
  }
  console.log(`leader segments   : ${data.segmentCount}`);
  console.log(`leader × text hits: ${data.leaderCrossText}`);
  if (data.crossDetail.length > 0) {
    console.log('crossings:', data.crossDetail.join(' | '));
  }
  const pass = data.overlapPairs === 0 && data.leaderCrossText === 0;
  console.log(pass ? 'PASS ✅ (0 overlap, 0 leader-through-text)' : 'FAIL ❌');
  if (!pass) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}

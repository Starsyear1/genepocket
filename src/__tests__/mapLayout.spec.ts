/**
 * 图谱/轨道布局纯函数单测（团队要求的「几何断言」）。
 *
 * 断言重点：
 * - `layoutRingLabels`：任意两个标签矩形不相交、矩形全部在画布内、数量守恒
 * - `layoutLinearLabels`：同上（线形标签不允许互相压字）
 * - `layoutLinearFeatures`：只画与窗口有交集的特征、泳道内不重叠
 * - `groupEnzymeMarkers`：相邻文字标签间距 ≥ 56px（序列页酶切轨道的硬要求）
 */
import { describe, expect, it } from 'vitest';

import {
  layoutLinearFeatures,
  layoutLinearLabels,
  layoutRingLabels,
  rectsIntersect,
  truncateToWidth,
  type RingLabelInput,
} from '../core/geometry';
import { groupEnzymeMarkers } from '../ui/seq/enzymeMarkers';

const CANVAS = { width: 390, height: 620 };
const CENTER = { cx: CANVAS.width / 2, cy: CANVAS.height / 2, radius: 140 };

function makeRingItems(count: number): RingLabelInput[] {
  const names = [
    'CMV enhancer',
    'CMV promoter',
    'EGFP',
    'BGH poly(A)',
    'pUC ori',
    'AmpR',
    'SV40 ori',
    'T7 promoter',
    'M13 fwd',
    'lacZ alpha',
    'WPRE',
    'Kozak',
  ];
  return Array.from({ length: count }, (_value, index) => ({
    id: `f${index}`,
    text: names[index % names.length],
    angleDeg: (360 / count) * index - 90,
    priority: 10,
  }));
}

function exactWidth(text: string): number {
  return text.length * 6.4;
}

describe('layoutRingLabels', () => {
  it('10 个标签：矩形互不相交且都在画布内', () => {
    const { placed, overflow } = layoutRingLabels(makeRingItems(10), {
      ...CENTER,
      ...CANVAS,
      measure: exactWidth,
      maxLabels: 40,
    });

    expect(placed.length).toBeGreaterThanOrEqual(8);
    expect(placed.length + overflow.left.length + overflow.right.length).toBe(10);

    for (const label of placed) {
      expect(label.rect.x).toBeGreaterThanOrEqual(0);
      expect(label.rect.y).toBeGreaterThanOrEqual(0);
      expect(label.rect.x + label.rect.w).toBeLessThanOrEqual(CANVAS.width);
      expect(label.rect.y + label.rect.h).toBeLessThanOrEqual(CANVAS.height);
    }

    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(
          rectsIntersect(placed[i].rect, placed[j].rect),
          `${placed[i].text} 与 ${placed[j].text} 相交`,
        ).toBe(false);
      }
    }
  });

  it('同列相邻标签垂直间距 ≥ 18px', () => {
    const { placed } = layoutRingLabels(makeRingItems(12), {
      ...CENTER,
      ...CANVAS,
      measure: exactWidth,
    });
    for (const side of ['left', 'right'] as const) {
      const column = placed
        .filter((label) => label.side === side)
        .sort((a, b) => a.textY - b.textY);
      for (let i = 1; i < column.length; i += 1) {
        expect(column[i].textY - column[i - 1].textY).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it('标签过多时进入 overflow，数量守恒', () => {
    const items = makeRingItems(40);
    const { placed, overflow } = layoutRingLabels(items, {
      ...CENTER,
      width: 240,
      height: 300,
      measure: exactWidth,
      maxLabels: 40,
    });
    expect(placed.length + overflow.left.length + overflow.right.length).toBe(40);
    expect(overflow.left.length + overflow.right.length).toBeGreaterThan(0);
  });

  it('输出稳定（同一输入两次结果一致）', () => {
    const items = makeRingItems(10);
    const a = layoutRingLabels(items, { ...CENTER, ...CANVAS, measure: exactWidth });
    const b = layoutRingLabels(items, { ...CENTER, ...CANVAS, measure: exactWidth });
    expect(a.placed.map((label) => `${label.id}:${Math.round(label.textY)}`)).toEqual(
      b.placed.map((label) => `${label.id}:${Math.round(label.textY)}`),
    );
  });
});

describe('layoutLinearLabels', () => {
  it('文字互不重叠且不越右边界', () => {
    const placed = layoutLinearLabels(
      [
        { id: 'a', text: 'CMV enhancer', x: 10 },
        { id: 'b', text: 'EGFP', x: 20 },
        { id: 'c', text: 'BGH poly(A)', x: 22 },
        { id: 'd', text: 'pUC ori', x: 300 },
      ],
      { width: 390, top: 20, measure: exactWidth },
    );
    expect(placed).toHaveLength(4);
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(rectsIntersect(placed[i].rect, placed[j].rect)).toBe(false);
      }
      expect(placed[i].rect.x + placed[i].rect.w).toBeLessThanOrEqual(390);
    }
  });

  it('宽度不足时右侧截断而不是丢弃', () => {
    const placed = layoutLinearLabels([{ id: 'a', text: 'A very long feature name', x: 300 }], {
      width: 390,
      top: 20,
      measure: exactWidth,
    });
    expect(placed).toHaveLength(1);
    expect(placed[0].truncated).toBe(true);
  });
});

describe('layoutLinearFeatures', () => {
  const items = [
    { id: 'cmv', start: 0, end: 600 },
    { id: 'egfp', start: 700, end: 1422 },
    { id: 'bgh', start: 1500, end: 1700 },
    { id: 'ori', start: 1700, end: 2400 },
    { id: 'ampr', start: 2400, end: 3200 },
    { id: 'wp', start: 600, end: 700 },
  ];
  const xOf = (base: number): number => 16 + base * 0.075;
  const width = 390;

  it('与窗口有交集即绘制（含跨窗口的截断特征）', () => {
    const { bars } = layoutLinearFeatures(items, { xOf, width, padding: 16, maxLanes: 4 });
    const ids = bars.map((bar) => bar.item.id);
    expect(ids).toContain('egfp');
    expect(ids).toContain('cmv');
    // 缩放后只看局部窗口：EGFP 仍应出现（起始点早于窗口左边界）
    const zoomed = layoutLinearFeatures(items, {
      xOf: (base) => 16 + (base - 650) * 2,
      width,
      padding: 16,
      maxLanes: 4,
    });
    expect(zoomed.bars.map((bar) => bar.item.id)).toContain('egfp');
  });

  it('泳道内水平不重叠，最多 4 层', () => {
    const { bars } = layoutLinearFeatures(items, { xOf, width, padding: 16, maxLanes: 4 });
    for (const lane of [0, 1, 2, 3]) {
      const inLane = bars.filter((bar) => bar.lane === lane).sort((a, b) => a.x1 - b.x1);
      for (let i = 1; i < inLane.length; i += 1) {
        expect(inLane[i].x1).toBeGreaterThanOrEqual(inLane[i - 1].x2);
      }
    }
    expect(Math.max(...bars.map((bar) => bar.lane))).toBeLessThanOrEqual(3);
  });

  it('画布外的特征被裁掉，不产生负宽度', () => {
    const { bars } = layoutLinearFeatures(items, {
      xOf: (base) => 16 + base - 5000,
      width,
      padding: 16,
      maxLanes: 4,
    });
    expect(bars).toHaveLength(0);
  });
});

describe('groupEnzymeMarkers', () => {
  const sites = [
    { name: 'EcoRI', base: 100 },
    { name: 'BamHI', base: 101 },
    { name: 'HindIII', base: 300 },
    { name: 'XhoI', base: 305 },
    { name: 'PstI', base: 700 },
  ];
  const xOf = (base: number): number => base * 0.3;

  it('相近位点聚合，count 守恒', () => {
    const markers = groupEnzymeMarkers(sites, { xOf });
    expect(markers.reduce((sum, marker) => sum + marker.count, 0)).toBe(sites.length);
    const merged = markers.filter((marker) => marker.count > 1);
    expect(merged.length).toBeGreaterThanOrEqual(1);
    expect(merged[0].label.startsWith('▾')).toBe(true);
  });

  it('相邻文字标签起点间距 ≥ 56px（不重叠的硬保证）', () => {
    const dense = Array.from({ length: 40 }, (_value, index) => ({
      name: `E${index}`,
      base: index * 40,
    }));
    const markers = groupEnzymeMarkers(dense, { xOf, minLabelGapPx: 56 });
    const labelled = markers.filter((marker) => marker.showLabel);
    for (let i = 1; i < labelled.length; i += 1) {
      expect(labelled[i].x - labelled[i - 1].x).toBeGreaterThanOrEqual(56);
    }
  });

  it('结果按 x 升序且互不重合', () => {
    const markers = groupEnzymeMarkers(sites, { xOf });
    for (let i = 1; i < markers.length; i += 1) {
      expect(markers[i].x).toBeGreaterThan(markers[i - 1].x);
    }
  });
});

describe('truncateToWidth', () => {
  it('放得下原样返回，放不下加省略号且不超宽', () => {
    const measure = exactWidth;
    expect(truncateToWidth('EGFP', 100, measure)).toEqual({ text: 'EGFP', truncated: false });
    const clamped = truncateToWidth('A very long feature name', 60, measure);
    expect(clamped.truncated).toBe(true);
    expect(clamped.text.endsWith('…')).toBe(true);
    expect(measure(clamped.text)).toBeLessThanOrEqual(60);
  });
});

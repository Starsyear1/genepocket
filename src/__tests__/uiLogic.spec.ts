/**
 * UI 层纯逻辑单测（不碰 DOM）：
 * - 行虚拟化窗口计算
 * - 序列视图像素换算（缩放后位置仍自洽）
 * - 缩放档位
 */
import { describe, expect, it } from 'vitest';

import { computeSeqLayout } from '../core/geometry';
import { selectionRangeBetween } from '../ui/hooks/usePointerSelect';
import { computeVirtualWindow } from '../ui/hooks/useVirtualWindow';
import {
  SEQ_FONT_STEPS,
  indexOfFontStep,
  makeSeqMetrics,
  stepFontSize,
} from '../ui/seq/seqMetrics';

describe('computeVirtualWindow', () => {
  it('渲染区间覆盖可见行并带 overscan', () => {
    const win = computeVirtualWindow({
      scrollTop: 1000,
      viewportHeight: 600,
      rowHeight: 20,
      totalCount: 500,
      overscan: 2,
    });
    expect(win.firstVisible).toBe(50);
    expect(win.renderFrom).toBe(48);
    // 可见 31 行（ceil(600/20)+1）+ 2
    expect(win.renderTo).toBe(50 + 31 + 2);
    expect(win.offsetY).toBe(48 * 20);
    expect(win.totalHeight).toBe(500 * 20);
  });

  it('滚动到底部不越界', () => {
    const win = computeVirtualWindow({
      scrollTop: 99_999,
      viewportHeight: 600,
      rowHeight: 20,
      totalCount: 100,
    });
    expect(win.firstVisible).toBe(99);
    expect(win.renderFrom).toBeLessThanOrEqual(win.firstVisible);
    expect(win.renderTo).toBeLessThanOrEqual(100);
  });

  it('空列表不崩', () => {
    const win = computeVirtualWindow({
      scrollTop: 0,
      viewportHeight: 600,
      rowHeight: 20,
      totalCount: 0,
    });
    expect(win.totalHeight).toBe(0);
    expect(win.renderFrom).toBe(0);
    expect(win.renderTo).toBe(0);
  });
});

describe('makeSeqMetrics', () => {
  const layout = computeSeqLayout({
    containerWidth: 390,
    viewportHeight: 700,
    fontSizePx: 14,
    seqLength: 4_732,
    mode: 'multi',
  });
  const metrics = makeSeqMetrics(layout, 4_732);

  it('第 0 个碱基落在行首坐标列之后（原点 = gutterWidth），第 10 个碱基跨一个组宽', () => {
    expect(metrics.xOf(0)).toBe(metrics.gutterWidth);
    expect(metrics.xOf(10)).toBeCloseTo(metrics.gutterWidth + metrics.perGroupW, 5);
  });

  it('xOf / baseAt 互为反函数（每个碱基中心点命中自己）', () => {
    for (const base of [0, 1, 9, 10, 29, 30, 137, 4_731]) {
      const x = metrics.xOf(base) + metrics.charWidth / 2;
      const y = metrics.yOf(base) + metrics.lineHeight / 2;
      expect(metrics.baseAt(x, y, 0)).toBe(base);
    }
  });

  it('超出序列长度的位置返回 null', () => {
    const x = metrics.xOf(0) + metrics.charWidth / 2;
    const y = metrics.yOf(4_731) + metrics.lineHeight * 3;
    expect(metrics.baseAt(x, y, 0)).toBeNull();
  });

  it('可见窗口随 scrollTop 单调前进', () => {
    const top = metrics.windowRange(0, 400);
    const lower = metrics.windowRange(metrics.lineHeight * 5, 400);
    expect(top.start).toBe(0);
    expect(lower.start).toBe(metrics.basesPerLine * 5);
    expect(lower.end).toBeGreaterThan(top.end);
  });

  it('翻译行额外高度通过 rowHeight 参数生效', () => {
    const withTranslation = makeSeqMetrics(layout, 4_732, layout.lineHeight + 30);
    // 块行高（yOf/baseAt 用）随参数走；文本行高保持 layout.lineHeight（Benchling 双链布局后二者分离）
    expect(withTranslation.rowHeight).toBe(layout.lineHeight + 30);
    expect(withTranslation.lineHeight).toBe(layout.lineHeight);
    expect(withTranslation.yOf(0)).toBe(0);
    expect(withTranslation.yOf(metrics.basesPerLine)).toBe(layout.lineHeight + 30);
  });
});

describe('缩放档位', () => {
  it('8 档且严格递增', () => {
    expect(SEQ_FONT_STEPS).toHaveLength(8);
    for (let i = 1; i < SEQ_FONT_STEPS.length; i += 1) {
      expect(SEQ_FONT_STEPS[i]).toBeGreaterThan(SEQ_FONT_STEPS[i - 1]);
    }
  });

  it('stepFontSize 在两端夹取', () => {
    expect(stepFontSize(SEQ_FONT_STEPS[0], -1)).toBe(SEQ_FONT_STEPS[0]);
    expect(stepFontSize(SEQ_FONT_STEPS[7], 1)).toBe(SEQ_FONT_STEPS[7]);
    expect(stepFontSize(SEQ_FONT_STEPS[3], 1)).toBe(SEQ_FONT_STEPS[4]);
  });

  it('indexOfFontStep 对非档位值取最近档', () => {
    expect(indexOfFontStep(14)).toBe(2);
    expect(indexOfFontStep(16.9)).toBe(3);
    expect(indexOfFontStep(15)).toBe(2); // 等距时取较小档，保证 +/- 行为稳定
    expect(indexOfFontStep(999)).toBe(7);
  });
});

describe('selectionRangeBetween（拖选区间数学）', () => {
  it('正向拖过 40 个碱基 → 长度 41（含首尾，误差 ±1 内）', () => {
    const range = selectionRangeBetween(10, 50, 4_732);
    expect(range).toEqual({ start: 10, end: 51 });
    expect((range?.end ?? 0) - (range?.start ?? 0)).toBe(41);
  });

  it('反向拖（右→左）得到相同区间', () => {
    expect(selectionRangeBetween(50, 10, 4_732)).toEqual({ start: 10, end: 51 });
  });

  it('原地点击 → 1 bp 选区', () => {
    expect(selectionRangeBetween(7, 7, 100)).toEqual({ start: 7, end: 8 });
  });

  it('越界夹取到序列长度', () => {
    expect(selectionRangeBetween(95, 500, 100)).toEqual({ start: 95, end: 100 });
    expect(selectionRangeBetween(-20, 5, 100)).toEqual({ start: 0, end: 6 });
  });

  it('空序列/非法输入返回 null', () => {
    expect(selectionRangeBetween(0, 0, 0)).toBeNull();
    expect(selectionRangeBetween(Number.NaN, 3, 100)).toBeNull();
  });
});

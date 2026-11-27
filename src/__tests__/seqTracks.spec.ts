/**
 * 序列页轨道坐标（P0 回归）：
 *
 * 轨道是「可见窗口概览条」，必须用 `windowXOf` 线性映射；
 * 早期实现用「行内列号」映射（一行 30 bp），任何长于一行的特征都会被映射到画布外、
 * 再被裁成满宽（现象：一条紫条横跨整屏）。
 *
 * 三个断言直接对应验收条件，另加「特征轨与酶切轨同碱基 x 一致」的对齐断言。
 */
import { describe, expect, it } from 'vitest';

import { layoutLinearFeatures, windowXOf } from '../core/geometry';
import { groupEnzymeMarkers } from '../ui/seq/enzymeMarkers';

const WIDTH = 390;
const PAD = 16;

function xOfFor(windowStart: number, windowBases: number): (base: number) => number {
  return windowXOf({ windowStart, windowBases, width: WIDTH, padding: PAD });
}

describe('windowXOf', () => {
  it('窗口起点落在左内边距，窗口末尾落在 PAD + width', () => {
    const xOf = xOfFor(0, 780);
    expect(xOf(0)).toBe(PAD);
    expect(xOf(780)).toBe(PAD + WIDTH);
  });

  it('单调递增（碱基越大 x 越大）', () => {
    const xOf = xOfFor(1700, 780);
    expect(xOf(1800)).toBeGreaterThan(xOf(1700));
    expect(xOf(2480)).toBeGreaterThan(xOf(2400));
  });
});

describe('特征轨条宽（P0 回归）', () => {
  it('窗口 [0,780)、特征 1..304 → 条宽 ≈ width×304/780，且右端不贴边', () => {
    const xOf = xOfFor(0, 780);
    const { bars } = layoutLinearFeatures([{ id: 'cmv', start: 1, end: 304 }], {
      xOf,
      width: WIDTH,
      padding: 0,
      maxLanes: 3,
    });
    expect(bars).toHaveLength(1);
    const bar = bars[0];
    const expected = (WIDTH * 304) / 780;
    expect(Math.abs(bar.x2 - bar.x1 - expected)).toBeLessThanOrEqual(2);
    // 旧实现会把它拉成满宽；这里必须明显小于满宽
    expect(bar.x2 - bar.x1).toBeLessThan(WIDTH * 0.6);
    expect(bar.x2).toBeLessThan(WIDTH - 2);
    expect(bar.x1).toBeCloseTo(PAD + (WIDTH * 1) / 780, 1);
  });

  it('窗口 [1700,2480)、特征 1700..1900 → 从 PAD 起步、宽 ≈ width×200/780', () => {
    const xOf = xOfFor(1700, 780);
    const { bars } = layoutLinearFeatures([{ id: 'sv40', start: 1700, end: 1900 }], {
      xOf,
      width: WIDTH,
      padding: 0,
      maxLanes: 3,
    });
    expect(bars).toHaveLength(1);
    const bar = bars[0];
    expect(bar.x1).toBeCloseTo(PAD, 5);
    expect(Math.abs(bar.x2 - bar.x1 - (WIDTH * 200) / 780)).toBeLessThanOrEqual(2);
  });

  it('完全跨出窗口的特征不出现在 bars 里', () => {
    const xOf = xOfFor(700, 780);
    const { bars } = layoutLinearFeatures(
      [
        { id: 'inside', start: 800, end: 900 },
        { id: 'after', start: 2000, end: 2100 },
        { id: 'before', start: 0, end: 300 },
      ],
      { xOf, width: WIDTH, padding: 0, maxLanes: 3 },
    );
    expect(bars.map((bar) => bar.item.id)).toEqual(['inside']);
  });

  it('跨窗口左边界的长特征从 0 处截断（不越界、不满宽以外溢）', () => {
    const xOf = xOfFor(700, 780);
    const { bars } = layoutLinearFeatures([{ id: 'egfp', start: 300, end: 1422 }], {
      xOf,
      width: WIDTH,
      padding: 0,
      maxLanes: 3,
    });
    expect(bars).toHaveLength(1);
    // 左端截断到 0；右端落在窗口内 1422 处（未到窗口末 1480），因此 < WIDTH
    expect(bars[0].x1).toBe(0);
    expect(bars[0].x2).toBeCloseTo(PAD + ((1422 - 700) / 780) * WIDTH, 1);
    expect(bars[0].x2).toBeLessThan(WIDTH);
  });
});

describe('特征轨与酶切轨对齐', () => {
  it('同一碱基在两条轨道上的 x 相差 ≤ 1px', () => {
    const xOf = xOfFor(1700, 780);
    const base = 1900;
    const { bars } = layoutLinearFeatures([{ id: 'f', start: base, end: base + 50 }], {
      xOf,
      width: WIDTH,
      padding: 0,
      maxLanes: 3,
    });
    const markers = groupEnzymeMarkers([{ name: 'EcoRI', base }], { xOf });
    expect(markers).toHaveLength(1);
    expect(Math.abs(bars[0].x1 - markers[0].x)).toBeLessThanOrEqual(1);
  });
});

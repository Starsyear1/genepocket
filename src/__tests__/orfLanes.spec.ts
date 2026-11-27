/**
 * ORF 轨道泳道排布：重叠 ORF 必须分行，轨道高度随泳道数增加。
 */
import { describe, expect, it } from 'vitest';

import type { Orf } from '../core/orfs';
import { layoutOrfLanes } from '../ui/seq/orfLanes';
import { gpLaneMetrics } from '../ui/seq/seqMetrics';

function makeOrf(start: number, end: number): Orf {
  return {
    start,
    end,
    strand: 1,
    frame: 0,
    aaLength: Math.max(1, Math.floor((end - start) / 3) - 1),
    hasStop: true,
  };
}

describe('ORF 轨道泳道', () => {
  it('重叠的 ORF 自动分到不同泳道', () => {
    const layout = layoutOrfLanes([makeOrf(0, 300), makeOrf(100, 400)], 0, 500);
    expect(layout.laneCount).toBe(2);
    expect(layout.items.map((item) => item.lane)).toEqual([0, 1]);
  });

  it('互不重叠的 ORF 共用一条泳道', () => {
    const layout = layoutOrfLanes([makeOrf(0, 100), makeOrf(120, 300)], 0, 500);
    expect(layout.laneCount).toBe(1);
    expect(layout.items.every((item) => item.lane === 0)).toBe(true);
  });

  it('同一行内三条互相重叠的 ORF → 三条泳道', () => {
    const layout = layoutOrfLanes(
      [makeOrf(0, 200), makeOrf(50, 260), makeOrf(90, 300)],
      0,
      400,
    );
    expect(layout.laneCount).toBe(3);
    expect(new Set(layout.items.map((item) => item.lane)).size).toBe(3);
  });

  it('轨道高度 = 泳道数 × 14px', () => {
    const lane = gpLaneMetrics(
      12,
      {
        showEnzymes: false,
        showFeatures: false,
        showOrfs: true,
        showTranslation: false,
        showPrimers: false,
      },
      2,
      3,
    );
    expect(lane.orfH).toBe(42);
    const off = gpLaneMetrics(
      12,
      {
        showEnzymes: false,
        showFeatures: false,
        showOrfs: false,
        showTranslation: false,
        showPrimers: false,
      },
      2,
      3,
    );
    expect(off.orfH).toBe(0);
  });
});

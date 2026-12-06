import { describe, expect, it } from 'vitest';

import type { Primer } from '../types';
import { layoutPrimerLanes, PRIMER_SUBLANE_H } from '../ui/seq/primerLanes';
import { gpLaneMetrics } from '../ui/seq/seqMetrics';

function primer(over: Partial<Primer> & { id: string }): Primer {
  return {
    name: 'P1',
    sequence: 'ACGT',
    bindStart: 0,
    bindEnd: 4,
    strand: 1,
    tm: 60,
    color: '#4caf50',
    createdAt: 0,
    ...over,
  };
}

describe('引物标签分层（一层叠一层）', () => {
  it('同一位置的两条正向引物分到两层，不再互相压住', () => {
    const layout = layoutPrimerLanes(
      [
        primer({ id: 'a', bindStart: 10, bindEnd: 30, name: 'M13R-48(RV-M) primer' }),
        primer({ id: 'b', bindStart: 10, bindEnd: 30, name: 'M13R-48(RV-M) primer' }),
      ],
      0,
      100,
      8,
    );
    expect(layout.fwdLanes).toBe(2);
    expect(new Set(layout.items.map((item) => item.lane))).toEqual(new Set([0, 1]));
  });

  it('横向错开、名字不重叠时复用同一层', () => {
    const layout = layoutPrimerLanes(
      [
        primer({ id: 'a', bindStart: 0, bindEnd: 6, name: 'F1' }),
        primer({ id: 'b', bindStart: 60, bindEnd: 66, name: 'F2' }),
      ],
      0,
      100,
      8,
    );
    expect(layout.fwdLanes).toBe(1);
    expect(layout.items.every((item) => item.lane === 0)).toBe(true);
  });

  it('正向 / 反向分开计数', () => {
    const layout = layoutPrimerLanes(
      [
        primer({ id: 'f1', bindStart: 5, bindEnd: 20, strand: 1, name: 'Fwd-A' }),
        primer({ id: 'f2', bindStart: 5, bindEnd: 20, strand: 1, name: 'Fwd-B' }),
        primer({ id: 'r1', bindStart: 30, bindEnd: 45, strand: -1, name: 'Rev-A' }),
      ],
      0,
      100,
      8,
    );
    expect(layout.fwdLanes).toBe(2);
    expect(layout.revLanes).toBe(1);
  });

  it('不属于本行的引物不参与分层', () => {
    const layout = layoutPrimerLanes(
      [primer({ id: 'a', bindStart: 200, bindEnd: 220 })],
      0,
      100,
      8,
    );
    expect(layout.items).toHaveLength(0);
    expect(layout.fwdLanes).toBe(0);
    expect(layout.revLanes).toBe(0);
  });

  it('行高随子泳道数增加，每条 +18px', () => {
    const flags = {
      showEnzymes: false,
      showFeatures: false,
      showOrfs: false,
      showTranslation: false,
      showPrimers: true,
    };
    const one = gpLaneMetrics(12, flags, 2, 1, 1, 1);
    const two = gpLaneMetrics(12, flags, 2, 1, 2, 1);
    const three = gpLaneMetrics(12, flags, 2, 1, 2, 3);
    expect(two.rowHeight - one.rowHeight).toBe(PRIMER_SUBLANE_H);
    // 反向多一层同样 +18px（两条半泳道各自独立）
    expect(three.rowHeight - two.rowHeight).toBe(2 * PRIMER_SUBLANE_H);
  });
});

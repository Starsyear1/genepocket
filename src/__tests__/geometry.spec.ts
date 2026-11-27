import { describe, expect, it } from 'vitest';

import {
  angleOfBase,
  angleToBase,
  arcPath,
  arrowArcPath,
  computeSeqLayout,
  FONT_SIZE_STEPS,
  hitTestBase,
  layoutLabels,
  polarToXY,
  screenToAngle,
  splitFeatureSpans,
} from '../core/geometry';
import type { LabelInput } from '../types';

describe('splitFeatureSpans — 跨原点特征拆分', () => {
  it('end 超出序列长度时拆成「末尾 + 开头」两段', () => {
    expect(splitFeatureSpans({ start: 3464, end: 4253 }, 3781)).toEqual([
      { start: 3464, end: 3781 },
      { start: 0, end: 472 },
    ]);
  });

  it('有 segments 时按分段展开，移位段只取环绕部分', () => {
    expect(
      splitFeatureSpans(
        {
          start: 3464,
          end: 4253,
          segments: [
            { start: 3464, end: 3781 },
            { start: 3781, end: 4253 },
          ],
        },
        3781,
      ),
    ).toEqual([
      { start: 3464, end: 3781 },
      { start: 0, end: 472 },
    ]);
  });

  it('普通特征保持不变', () => {
    expect(splitFeatureSpans({ start: 10, end: 20 }, 3781)).toEqual([{ start: 10, end: 20 }]);
  });
});

describe('角度与坐标', () => {
  it('0 号碱基在 12 点方向（−90°），顺时针增长', () => {
    expect(angleOfBase(0, 100, 0)).toBe(-90);
    expect(angleOfBase(25, 100, 0)).toBe(0);
    expect(angleOfBase(50, 100, 0)).toBe(90);
    expect(angleOfBase(0, 100, 30)).toBe(-60);
  });

  it('polarToXY：−90° 朝上，0° 朝右，90° 朝下（顺时针）', () => {
    const up = polarToXY(100, 100, 50, -90);
    expect(Math.round(up.x)).toBe(100);
    expect(Math.round(up.y)).toBe(50);
    const right = polarToXY(100, 100, 50, 0);
    expect(Math.round(right.x)).toBe(150);
    expect(Math.round(right.y)).toBe(100);
    const down = polarToXY(100, 100, 50, 90);
    expect(Math.round(down.x)).toBe(100);
    expect(Math.round(down.y)).toBe(150);
  });

  it('screenToAngle / angleToBase 互逆', () => {
    const cx = 150;
    const cy = 150;
    const r = 100;
    // 取角度为整数的 4 个档位，避免浮点误差干扰 floor
    for (const idx of [0, 25, 50, 75]) {
      const angle = angleOfBase(idx, 100, 0);
      const p = polarToXY(cx, cy, r, angle);
      const screen = screenToAngle(p, cx, cy);
      expect(screen).toBeCloseTo(((angle % 360) + 360) % 360, 6);
      expect(angleToBase(screen, 100, 0)).toBe(idx);
    }
  });

  it('hitTestBase 考虑旋转角', () => {
    const p = polarToXY(0, 0, 100, -90); // 12 点方向
    expect(hitTestBase(p, 0, 0, 100, 0)).toBe(0);
    // 旋转 90° 后，12 点方向对应 3/4 圈处的碱基
    expect(hitTestBase(p, 0, 0, 100, 90)).toBe(75);
  });
});

describe('arcPath', () => {
  it('普通弧只有一条 A 命令', () => {
    const path = arcPath(100, 100, 50, -90, 0);
    expect(path.startsWith('M ')).toBe(true);
    expect((path.match(/A /g) ?? []).length).toBe(1);
  });

  it('整圈拆成两段弧（SVG 不能画整圆）', () => {
    const path = arcPath(100, 100, 50, -90, 270);
    expect((path.match(/A /g) ?? []).length).toBe(2);
  });

  it('跨 360 / 负角度也能画', () => {
    expect(arcPath(100, 100, 50, -90, 450).length).toBeGreaterThan(0);
    expect(arcPath(0, 0, 10, 0, 0)).toBe('');
  });

  it('arrowArcPath 追加三角', () => {
    const path = arrowArcPath(100, 100, 50, -90, 0, 8);
    expect(path).toContain('Z');
  });
});

describe('layoutLabels', () => {
  const items: LabelInput[] = Array.from({ length: 30 }, (_, i) => ({
    id: `f${i}`,
    angleDeg: (360 / 30) * i,
    text: `Feature ${i}`,
    priority: i % 3 === 0 ? 30 : i % 3 === 1 ? 20 : 10,
    anchorX: 0,
    anchorY: 0,
  }));

  it('30 个标签零重叠（同层角间隙满足要求）', () => {
    const { placed, overflow } = layoutLabels(items, {
      cx: 200,
      cy: 200,
      radius: 120,
      laneGap: 18,
      maxLanes: 6,
      labelWidth: (text) => text.length * 7,
    });
    expect(placed.length + overflow.reduce((acc, g) => acc + g.count, 0)).toBe(30);
    expect(placed).toHaveLength(30);

    // 同层任意两条的角距必须 >= 该层所需间隙（各标签宽度不同，取两者需求的均值）
    for (const lane of new Set(placed.map((p) => p.lane))) {
      const sameLane = placed.filter((p) => p.lane === lane);
      const radius = 120 + lane * 18;
      const needOf = (item: (typeof sameLane)[number]): number =>
        ((item.text.length * 7 + 8) * 360) / (2 * Math.PI * radius);
      for (let i = 0; i < sameLane.length; i += 1) {
        for (let j = i + 1; j < sameLane.length; j += 1) {
          const a = sameLane[i].angleDeg % 360;
          const b = sameLane[j].angleDeg % 360;
          const diff = Math.abs(((a - b + 540) % 360) - 180);
          expect(diff).toBeGreaterThanOrEqual((needOf(sameLane[i]) + needOf(sameLane[j])) / 2 - 1e-6);
        }
      }
    }
  });

  it('超高密度时折叠为 +N 溢出组', () => {
    const dense: LabelInput[] = Array.from({ length: 120 }, (_, i) => ({
      id: `d${i}`,
      angleDeg: i * 3,
      text: 'A very long feature label',
      priority: 10,
      anchorX: 0,
      anchorY: 0,
    }));
    const { placed, overflow } = layoutLabels(dense, {
      cx: 200,
      cy: 200,
      radius: 120,
      labelWidth: () => 160,
    });
    expect(placed.length).toBeLessThan(120);
    expect(overflow.length).toBeGreaterThan(0);
    expect(overflow.reduce((acc, g) => acc + g.count, 0)).toBe(120 - placed.length);
  });

  it('优先级高的先放置', () => {
    const { placed } = layoutLabels(
      [
        { id: 'low', angleDeg: 0, text: 'low', priority: 10, anchorX: 0, anchorY: 0 },
        { id: 'high', angleDeg: 0, text: 'high', priority: 30, anchorX: 0, anchorY: 0 },
      ],
      { cx: 100, cy: 100, radius: 80, labelWidth: () => 60 },
    );
    expect(placed[0].id).toBe('high');
  });
});

describe('computeSeqLayout', () => {
  it('basesPerLine 是 10 的倍数且在 30..120', () => {
    const layout = computeSeqLayout({
      containerWidth: 390,
      viewportHeight: 700,
      fontSizePx: 14,
      seqLength: 20000,
      mode: 'multi',
    });
    expect(layout.basesPerLine % 10).toBe(0);
    expect(layout.basesPerLine).toBeGreaterThanOrEqual(30);
    expect(layout.basesPerLine).toBeLessThanOrEqual(120);
    expect(layout.totalLines).toBe(Math.ceil(20000 / layout.basesPerLine));
    expect(layout.charWidth).toBe(8.5);
    expect(layout.lineHeight).toBe(22);
  });

  it('单行模式 basesPerLine = 序列长度', () => {
    const layout = computeSeqLayout({
      containerWidth: 390,
      viewportHeight: 700,
      fontSizePx: 14,
      seqLength: 500,
      mode: 'single',
    });
    expect(layout.basesPerLine).toBe(500);
    expect(layout.totalLines).toBe(1);
  });

  it('10 档缩放', () => {
    expect(FONT_SIZE_STEPS).toHaveLength(10);
    expect(FONT_SIZE_STEPS[0]).toBe(8);
    expect(FONT_SIZE_STEPS[9]).toBe(32);
  });
});

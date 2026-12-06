import { describe, expect, it } from 'vitest';

import { computeGibson, molarConcentration, type GibsonComponent } from '../core/gibson';

const vector: GibsonComponent = { id: 'v', name: '载体', concentration: 50, length: 2686, ratio: 1 };
const insert: GibsonComponent = { id: 'i', name: '片段 1', concentration: 50, length: 500, ratio: 2 };

describe('Gibson 反应计算器', () => {
  it('摩尔浓度 = 质量浓度 × 1000 / (660 × bp)', () => {
    // 1000 bp / 50 ng/μL = 0.0758 pmol/μL（文献常用换算）
    expect(molarConcentration(50, 1000)).toBeCloseTo(0.07576, 5);
    expect(molarConcentration(50, 500)).toBeCloseTo(0.15152, 5);
  });

  it('非法输入不出数（浓度 / 长度 / 摩尔比 ≤ 0）', () => {
    expect(molarConcentration(0, 1000)).toBeNull();
    expect(molarConcentration(50, 0)).toBeNull();
    expect(molarConcentration(Number.NaN, 1000)).toBeNull();

    const result = computeGibson({
      components: [
        { ...vector, length: Number.NaN },
        { ...insert, ratio: 0 },
      ],
      totalVolume: 20,
    });
    expect(result.valid).toBe(false);
    expect(result.rows.every((row) => row.volume === null)).toBe(true);
  });

  it('体积按 摩尔比 ÷ 摩尔浓度 分配，且实际摩尔比与输入一致', () => {
    // 权重 = ratio × bp / conc：载体 1×2686/50 = 53.72，片段 2×500/50 = 20
    const result = computeGibson({
      components: [vector, insert],
      totalVolume: 10,
      dnaVolume: 10,
    });
    expect(result.valid).toBe(true);
    const [vecRow, insRow] = result.rows;
    expect(vecRow.volume).toBeCloseTo(10 * (53.72 / (53.72 + 20)), 6);
    expect(insRow.volume).toBeCloseTo(10 * (20 / (53.72 + 20)), 6);
    expect((vecRow.volume ?? 0) + (insRow.volume ?? 0)).toBeCloseTo(10, 9);
    // 实际摩尔比 1:2
    expect(insRow.actualRatio).toBeCloseTo(2, 6);
    expect(vecRow.actualRatio).toBeCloseTo(1, 9);
  });

  it('多片段同样只按权重归一，总体积 = DNA 合计体积', () => {
    const fragment2: GibsonComponent = { id: 'i2', name: '片段 2', concentration: 120, length: 800, ratio: 2 };
    const result = computeGibson({
      components: [vector, insert, fragment2],
      totalVolume: 20,
      dnaVolume: 5,
    });
    const sum = result.rows.reduce((acc, row) => acc + (row.volume ?? 0), 0);
    expect(sum).toBeCloseTo(5, 9);
    expect(result.remainderVolume).toBeCloseTo(15, 9);
    // 片段 2 更浓 → 同摩尔比下加得更少
    expect(result.rows[2].volume ?? 0).toBeLessThan(result.rows[1].volume ?? 0);
  });

  it('未给 DNA 体积时默认整管都是 DNA（剩余 0）', () => {
    const result = computeGibson({ components: [vector, insert], totalVolume: 20 });
    expect(result.dnaVolume).toBeCloseTo(20, 9);
    expect(result.remainderVolume).toBeCloseTo(0, 9);
  });

  it('DNA 体积大于总体积时按总体积封顶', () => {
    const result = computeGibson({ components: [vector, insert], totalVolume: 20, dnaVolume: 50 });
    expect(result.dnaVolume).toBeCloseTo(20, 9);
    expect(result.remainderVolume).toBeCloseTo(0, 9);
  });

  it('摩尔比变化会按比例改变体积，但总量不变', () => {
    const base = computeGibson({ components: [vector, { ...insert, ratio: 2 }], totalVolume: 20, dnaVolume: 10 });
    const doubled = computeGibson({ components: [vector, { ...insert, ratio: 4 }], totalVolume: 20, dnaVolume: 10 });
    expect(doubled.rows[1].actualRatio).toBeCloseTo(4, 6);
    const baseShare = (base.rows[1].volume ?? 0) / 10;
    const nextShare = (doubled.rows[1].volume ?? 0) / 10;
    expect(nextShare).toBeGreaterThan(baseShare);
    expect((doubled.rows[0].volume ?? 0) + (doubled.rows[1].volume ?? 0)).toBeCloseTo(10, 9);
  });

  it('物质量合计 = Σ 摩尔浓度 × 体积', () => {
    const result = computeGibson({ components: [vector, insert], totalVolume: 20, dnaVolume: 10 });
    const sum = result.rows.reduce((acc, row) => acc + (row.pmol ?? 0), 0);
    expect(result.totalPmol).toBeCloseTo(sum, 12);
    expect(result.totalPmol).toBeGreaterThan(0);
  });
});

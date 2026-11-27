import { describe, expect, it } from 'vitest';

import { analyzeDigest } from '../../core/digestCompat';
import { computeDigestReaction } from '../../core/digestReaction';

describe('酶切生化反应计算', () => {
  it('体积输入：DNA 40 μL + 10× Buffer 5 μL + 酶 1 μL，水补足', () => {
    const result = computeDigestReaction({
      dnaConc: 50,
      dnaVolume: 40,
      totalVolume: 50,
      enzymes: [
        { id: 'e1', mode: 'volume', ulPerUg: 1 },
      ],
    });
    expect(result.dnaMass).toBeCloseTo(2, 10);
    expect(result.dnaVolume).toBeCloseTo(40, 10);
    expect(result.bufferVolume).toBeCloseTo(5, 10);
    expect(result.enzymes[0].volume).toBeCloseTo(2, 10);
    expect(result.waterVolume).toBeCloseTo(3, 10);
    expect(result.glycerolPercent).toBeCloseTo(2, 10);
    expect(result.glycerolRisk).toBe(false);
  });

  it('质量输入与酶浓度模式：2 μg、10 U/μL、10 U/μg → 2 μL', () => {
    const result = computeDigestReaction({
      dnaConc: 50,
      dnaMass: 2,
      totalVolume: 50,
      enzymes: [
        { id: 'e1', mode: 'units', enzymeConc: 10, enzymeUnit: 'U/μL', unitsPerUg: 10 },
      ],
    });
    expect(result.dnaVolume).toBeCloseTo(40, 10);
    expect(result.enzymes[0].volume).toBeCloseTo(2, 10);
    expect(result.waterVolume).toBeCloseTo(3, 10);
  });

  it('甘油超过 10% 提示星号活性风险', () => {
    const result = computeDigestReaction({
      dnaConc: 50,
      dnaMass: 0.2,
      totalVolume: 10,
      enzymes: [
        { id: 'e1', mode: 'volume', ulPerUg: 5 },
        { id: 'e2', mode: 'volume', ulPerUg: 5 },
      ],
    });
    // 0.2 μg × 5 μL/μg × 2 个酶 = 2 μL 酶液 → 1 μL 甘油 / 10 μL = 10%
    expect(result.glycerolPercent).toBeCloseTo(10, 10);
    expect(result.glycerolRisk).toBe(false);
    const over = computeDigestReaction({
      dnaConc: 50,
      dnaMass: 0.3,
      totalVolume: 10,
      enzymes: [{ id: 'e1', mode: 'volume', ulPerUg: 10 }],
    });
    expect(over.glycerolPercent).toBeCloseTo(15, 10);
    expect(over.glycerolRisk).toBe(true);
  });

  it('体积不足时标记 overVolume 且水为 0', () => {
    const result = computeDigestReaction({
      dnaConc: 50,
      dnaVolume: 9,
      totalVolume: 10,
      enzymes: [{ id: 'e1', mode: 'volume', ulPerUg: 100 }],
    });
    expect(result.overVolume).toBe(true);
    expect(result.waterVolume).toBe(0);
  });
});

describe('多酶同管兼容性', () => {
  it('EcoRI + BamHI：NEB 存在共同 100% Buffer r2.1', () => {
    const result = analyzeDigest(['EcoRI', 'BamHI']);
    expect(result.fullMatches.some((match) => match.vendor === 'NEB')).toBe(true);
    expect(result.messages.some((message) => message.tone === 'ok')).toBe(true);
    expect(result.needsConfirm).toBe(false);
  });

  it('EcoRI + BamHI：会提示多供应商可任选', () => {
    const result = analyzeDigest(['EcoRI', 'BamHI']);
    expect(result.messages.some((message) => message.tone === 'info' && message.zh.includes('可任选'))).toBe(true);
  });

  it('EcoRI + DpnII：无共同 100% Buffer，只给简短结论', () => {
    const result = analyzeDigest(['EcoRI', 'DpnII']);
    expect(result.fullMatches).toHaveLength(0);
    expect(result.needsConfirm).toBe(true);
    expect(result.messages.some((message) => message.zh.includes('无共同 100% Buffer'))).toBe(true);
    expect(result.messages.some((message) => message.zh.includes('分步'))).toBe(false);
  });

  it('DpnII + BamHI：明确指出 DpnII 的 dam 甲基化阻断，不推荐菌株', () => {
    const result = analyzeDigest(['DpnII', 'BamHI']);
    expect(result.fullMatches).toHaveLength(0);
    const note = result.messages.find((message) => message.zh.includes('甲基化阻断'));
    expect(note?.zh).toContain('DpnII');
    expect(note?.zh).toContain('dam');
    expect(note?.zh).not.toContain('BamHI');
    expect(result.messages.some((message) => message.zh.includes('菌株'))).toBe(false);
  });

  it('BglII + SphI：均无 dam/dcm 阻断，不写甲基化提示', () => {
    const result = analyzeDigest(['BglII', 'SphI']);
    expect(result.messages.some((message) => message.zh.includes('甲基化'))).toBe(false);
  });

  it('DpnI + EcoRI：DpnI 依赖 dam 甲基化，不误报甲基化风险', () => {
    const result = analyzeDigest(['DpnI', 'EcoRI']);
    expect(result.fullMatches.some((match) => match.vendor === 'NEB')).toBe(true);
    expect(result.messages.some((message) => message.zh.includes('甲基化阻断'))).toBe(false);
  });
});

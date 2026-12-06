import { describe, expect, it } from 'vitest';

import { computeDpni, convertConc, toUnitPerUl } from '../../core/dpni';

describe('DpnI 酶量计算', () => {
  it('酶浓度模式：NEB 20000 U/mL、2 μg 模板、1 U/μg → 0.1 μL', () => {
    const result = computeDpni({
      dnaConc: 50,
      dnaVolume: 40,
      mode: 'units',
      enzymeConc: 20000,
      enzymeUnit: 'U/mL',
      unitsPerUg: 1,
    });
    expect(result.dnaMass).toBeCloseTo(2, 10);
    expect(result.requiredUnits).toBeCloseTo(2, 10);
    expect(result.enzymeVolume).toBeCloseTo(0.1, 10);
  });

  it('酶浓度模式：10 U/μL、2 μg 模板、1 U/μg → 0.2 μL', () => {
    const result = computeDpni({
      dnaConc: 50,
      dnaVolume: 40,
      mode: 'units',
      enzymeConc: 10,
      enzymeUnit: 'U/μL',
      unitsPerUg: 1,
    });
    expect(result.enzymeVolume).toBeCloseTo(0.2, 10);
  });

  it('体积比例模式：1 μL/μg、2 μg 模板 → 2 μL，且不输出 U', () => {
    const result = computeDpni({
      dnaConc: 50,
      dnaVolume: 40,
      mode: 'volume',
      ulPerUg: 1,
    });
    expect(result.dnaMass).toBeCloseTo(2, 10);
    expect(result.requiredUnits).toBeNull();
    expect(result.enzymeVolume).toBeCloseTo(2, 10);
  });

  it('手动浓度 5000 U/mL（= 5 U/μL）与 10 U/μg → 4 μL', () => {
    expect(toUnitPerUl(5000, 'U/mL')).toBeCloseTo(5, 10);
    const result = computeDpni({
      dnaConc: 50,
      dnaVolume: 40,
      mode: 'units',
      enzymeConc: 5000,
      enzymeUnit: 'U/mL',
      unitsPerUg: 10,
    });
    expect(result.requiredUnits).toBeCloseTo(20, 10);
    expect(result.enzymeVolume).toBeCloseTo(4, 10);
  });

  it('单位换算：20000 U/mL ⇄ 20 U/μL', () => {
    expect(convertConc(20000, 'U/mL', 'U/μL')).toBeCloseTo(20, 10);
    expect(convertConc(20, 'U/μL', 'U/mL')).toBeCloseTo(20000, 10);
  });

  it('非法输入不产生结果', () => {
    const units = computeDpni({
      dnaConc: 0,
      dnaVolume: 40,
      mode: 'units',
      enzymeConc: 10,
      enzymeUnit: 'U/μL',
      unitsPerUg: 1,
    });
    expect(units.valid).toBe(false);
    expect(units.enzymeVolume).toBeNull();
    const volume = computeDpni({ dnaConc: 50, dnaVolume: 40, mode: 'volume' });
    expect(volume.valid).toBe(false);
  });
});

/**
 * DpnI 酶量计算（纯函数，供工具页使用）。
 *
 * 两种输入方式二选一：
 * A. 酶浓度 + 酶量比
 *    模板质量 (μg) = 浓度 (ng/μL) × 体积 (μL) ÷ 1000
 *    所需酶量 (U)  = 模板质量 (μg) × 酶量比 (U/μg)
 *    加入体积 (μL) = 所需酶量 (U) ÷ 酶浓度 (U/μL)
 * B. 直接给加入比例 μL/μg
 *    加入体积 (μL) = 模板质量 (μg) × 比例 (μL/μg)
 */

/** 酶浓度单位 */
export type DpniConcUnit = 'U/mL' | 'U/μL';

/** 计算模式：按 Units 换算，或直接按 μL/μg */
export type DpniMode = 'units' | 'volume';

/** 默认酶量比（U/μg）：理论 1 U 可切 1 μg，实际常需上调 */
export const DEFAULT_UNITS_PER_UG = 10;

/** 统一换算成 U/μL */
export function toUnitPerUl(value: number, unit: DpniConcUnit): number {
  return unit === 'U/mL' ? value / 1000 : value;
}

/** 数值在两种单位间换算（20000 U/mL ⇄ 20 U/μL） */
export function convertConc(value: number, from: DpniConcUnit, to: DpniConcUnit): number {
  if (from === to) {
    return value;
  }
  return from === 'U/mL' ? value / 1000 : value * 1000;
}

export interface DpniInput {
  /** 模板 DNA 浓度 ng/μL */
  dnaConc: number;
  /** 模板 DNA 体积 μL */
  dnaVolume: number;
  mode: DpniMode;
  /** mode = units：酶浓度（按 enzymeUnit 计） */
  enzymeConc?: number;
  enzymeUnit?: DpniConcUnit;
  /** mode = units：酶量比 U/μg */
  unitsPerUg?: number;
  /** mode = volume：加入比例 μL/μg */
  ulPerUg?: number;
}

export interface DpniResult {
  /** 模板质量 μg */
  dnaMass: number | null;
  /** 所需酶量 U（mode = volume 时为 null） */
  requiredUnits: number | null;
  /** 加入体积 μL */
  enzymeVolume: number | null;
  valid: boolean;
}

function positive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

/** 计算需要加入的 DpnI 体积 */
export function computeDpni(input: DpniInput): DpniResult {
  const baseValid = positive(input.dnaConc) && positive(input.dnaVolume);
  const modeValid =
    input.mode === 'units'
      ? positive(input.enzymeConc) && positive(input.unitsPerUg)
      : positive(input.ulPerUg);
  if (!baseValid || !modeValid) {
    return { dnaMass: null, requiredUnits: null, enzymeVolume: null, valid: false };
  }
  const dnaMass = (input.dnaConc * input.dnaVolume) / 1000;
  if (input.mode === 'volume') {
    return {
      dnaMass,
      requiredUnits: null,
      enzymeVolume: dnaMass * (input.ulPerUg as number),
      valid: true,
    };
  }
  const requiredUnits = dnaMass * (input.unitsPerUg as number);
  const enzymeVolume = requiredUnits / toUnitPerUl(input.enzymeConc as number, input.enzymeUnit ?? 'U/μL');
  return { dnaMass, requiredUnits, enzymeVolume, valid: true };
}

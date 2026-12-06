/**
 * 内切酶生化反应体系计算（纯函数）。
 *
 * 输入模板 DNA 浓度与「体积 / 质量」二选一，给出总体积、10× Buffer 与各酶加入量，
 * 最后用水补足。每个酶同样支持两种输入方式：
 * - 酶浓度（U/mL 或 U/μL）+ 酶量比（U/μg）
 * - 直接给 μL/μg
 *
 * 商品酶保存液含 50% 甘油；反应体系里甘油超过 10% 容易产生星号活性，
 * 因此结果里同时给出甘油占比与风险标记。
 */
import { toUnitPerUl, type DpniConcUnit } from './dpni';

export type DigestEnzymeMode = 'units' | 'volume';

export interface DigestEnzymeInput {
  id: string;
  mode: DigestEnzymeMode;
  enzymeConc?: number;
  enzymeUnit?: DpniConcUnit;
  unitsPerUg?: number;
  ulPerUg?: number;
}

export interface DigestReactionInput {
  /** 模板 DNA 浓度 ng/μL */
  dnaConc: number;
  /** 输入方式 A：模板体积 μL */
  dnaVolume?: number;
  /** 输入方式 B：模板质量 μg */
  dnaMass?: number;
  /** 反应总体积 μL */
  totalVolume: number;
  enzymes: readonly DigestEnzymeInput[];
}

export interface DigestEnzymeResult {
  id: string;
  mode: DigestEnzymeMode;
  /** 加入体积 μL（输入不完整时为 null） */
  volume: number | null;
  valid: boolean;
}

export interface DigestReactionResult {
  valid: boolean;
  /** 解析后的模板质量 μg */
  dnaMass: number | null;
  /** 解析后的模板体积 μL */
  dnaVolume: number | null;
  /** 10× Buffer 体积 μL（总体积 ÷ 10） */
  bufferVolume: number | null;
  enzymes: DigestEnzymeResult[];
  /** ddH2O 补足体积 μL（不足时为 0） */
  waterVolume: number | null;
  /** 酶合计体积 μL */
  enzymeVolume: number;
  /** 甘油占反应体系百分比（酶液按 50% 甘油计） */
  glycerolPercent: number | null;
  /** 甘油 > 10%，有星号活性风险 */
  glycerolRisk: boolean;
  /** DNA + Buffer + 酶总量超过总体积 */
  overVolume: boolean;
}

function positive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function enzymeVolume(enzyme: DigestEnzymeInput, massUg: number): number | null {
  if (enzyme.mode === 'volume') {
    return positive(enzyme.ulPerUg) ? massUg * enzyme.ulPerUg : null;
  }
  if (!positive(enzyme.enzymeConc) || !positive(enzyme.unitsPerUg)) {
    return null;
  }
  const required = massUg * enzyme.unitsPerUg;
  return required / toUnitPerUl(enzyme.enzymeConc, enzyme.enzymeUnit ?? 'U/μL');
}

/** 计算整套酶切反应体系 */
export function computeDigestReaction(input: DigestReactionInput): DigestReactionResult {
  const massMode = positive(input.dnaMass);
  const volumeMode = positive(input.dnaVolume);
  const baseValid = positive(input.dnaConc) && positive(input.totalVolume) && (massMode || volumeMode);
  if (!baseValid) {
    return {
      valid: false,
      dnaMass: null,
      dnaVolume: null,
      bufferVolume: null,
      enzymes: input.enzymes.map((enzyme) => ({
        id: enzyme.id,
        mode: enzyme.mode,
        volume: null,
        valid: false,
      })),
      waterVolume: null,
      enzymeVolume: 0,
      glycerolPercent: null,
      glycerolRisk: false,
      overVolume: false,
    };
  }

  // 质量优先；只填体积时按浓度换算
  const dnaMass = massMode ? (input.dnaMass as number) : ((input.dnaVolume as number) * input.dnaConc) / 1000;
  const dnaVolume = volumeMode ? (input.dnaVolume as number) : (dnaMass * 1000) / input.dnaConc;

  const enzymes = input.enzymes.map((enzyme) => {
    const volume = enzymeVolume(enzyme, dnaMass);
    return { id: enzyme.id, mode: enzyme.mode, volume, valid: volume !== null };
  });
  const allValid = enzymes.every((enzyme) => enzyme.valid);
  const enzymeVolumeTotal = enzymes.reduce((sum, enzyme) => sum + (enzyme.volume ?? 0), 0);
  const bufferVolume = input.totalVolume / 10;
  const water = input.totalVolume - dnaVolume - bufferVolume - enzymeVolumeTotal;
  const glycerolPercent = (enzymeVolumeTotal * 0.5 * 100) / input.totalVolume;

  return {
    valid: allValid,
    dnaMass,
    dnaVolume,
    bufferVolume,
    enzymes,
    waterVolume: allValid ? Math.max(0, water) : null,
    enzymeVolume: enzymeVolumeTotal,
    glycerolPercent,
    glycerolRisk: allValid && glycerolPercent > 10,
    overVolume: allValid && water < 0,
  };
}

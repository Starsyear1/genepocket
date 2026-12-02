/**
 * 多肽性质计算（与 ExPASy ProtParam / Biopython 口径一致）。
 *
 * 约定：
 *   - 分子量按平均残基质量，Cys 完全还原，不考虑任何后修饰；
 *   - pI / 净电荷使用 Bjellqvist pKa，并考虑 N/C 端残基修正；
 *   - 消光系数在 280 nm：reduced = 5500·W + 1490·Y，
 *     oxidized = reduced + 125·floor(C/2)（每对二硫键 +125）；
 *   - 不稳定指数使用 Guruprasad 1990 的 DIWV 表，>40 为不稳定。
 */

import {
  AMINO_ACIDS,
  DIWV,
  RESIDUE_FREE_MASS,
  THREE_LETTER,
} from './proteinData';

export const WATER_MASS = 18.0153;

export const PROTEIN_AA_ORDER = [
  ...AMINO_ACIDS,
  'O',
  'U',
] as const;

export interface NetChargePoint {
  pH: number;
  charge: number;
}

export interface ProteinAnalysis {
  /** 去掉终止符后的氨基酸序列 */
  sequence: string;
  length: number;
  molecularWeight: number;
  pI: number;
  extinctionReduced: number;
  extinctionOxidized: number;
  abs01Reduced: number;
  abs01Oxidized: number;
  instabilityIndex: number;
  stable: boolean;
  counts: Record<string, number>;
  /** 百分比，0–100 */
  frequencies: Record<string, number>;
  netCharge: NetChargePoint[];
  /** 是否存在内部终止符 */
  hasInternalStop: boolean;
}

const POSITIVE_PKA: Record<string, number> = {
  Nterm: 7.5,
  K: 10.0,
  R: 12.0,
  H: 5.98,
};

const NEGATIVE_PKA: Record<string, number> = {
  Cterm: 3.55,
  D: 4.05,
  E: 4.45,
  C: 9.0,
  Y: 10.0,
};

const NTERM_PKA: Record<string, number> = {
  A: 7.59,
  M: 7.0,
  S: 6.93,
  P: 8.36,
  T: 6.82,
  V: 7.44,
  E: 7.7,
};

const CTERM_PKA: Record<string, number> = {
  D: 4.55,
  E: 4.75,
};

const CHARGED = ['K', 'R', 'H', 'D', 'E', 'C', 'Y'] as const;

function cleanProtein(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z*]/g, '');
}

export function countAminoAcids(sequence: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const aa of PROTEIN_AA_ORDER) {
    counts[aa] = 0;
  }
  for (const aa of sequence) {
    if (counts[aa] === undefined) {
      counts[aa] = 0;
    }
    counts[aa] += 1;
  }
  return counts;
}

/** 单字母 → 三字母；未知返回 Xaa */
export function threeLetter(aa: string): string {
  return THREE_LETTER[aa] ?? 'Xaa';
}

function chargeAtPh(sequence: string, counts: Record<string, number>, pH: number): number {
  if (sequence.length === 0) {
    return 0;
  }
  const first = sequence[0];
  const last = sequence[sequence.length - 1];
  const positive: Array<[number, number]> = [
    [NTERM_PKA[first] ?? POSITIVE_PKA.Nterm, 1],
    [POSITIVE_PKA.K, counts.K ?? 0],
    [POSITIVE_PKA.R, counts.R ?? 0],
    [POSITIVE_PKA.H, counts.H ?? 0],
  ];
  const negative: Array<[number, number]> = [
    [CTERM_PKA[last] ?? NEGATIVE_PKA.Cterm, 1],
    [NEGATIVE_PKA.D, counts.D ?? 0],
    [NEGATIVE_PKA.E, counts.E ?? 0],
    [NEGATIVE_PKA.C, counts.C ?? 0],
    [NEGATIVE_PKA.Y, counts.Y ?? 0],
  ];

  let value = 0;
  for (const [pKa, count] of positive) {
    value += count * (1 / (10 ** (pH - pKa) + 1));
  }
  for (const [pKa, count] of negative) {
    value -= count * (1 / (10 ** (pKa - pH) + 1));
  }
  return value;
}

export function proteinChargeAtPh(sequence: string, pH: number): number {
  const clean = cleanProtein(sequence).replace(/\*/g, '');
  return chargeAtPh(clean, countAminoAcids(clean), pH);
}

export function analyzeProtein(raw: string): ProteinAnalysis {
  const cleaned = cleanProtein(raw);
  const firstStop = cleaned.indexOf('*');
  const hasInternalStop = firstStop >= 0 && firstStop < cleaned.length - 1;
  const sequence = cleaned.replace(/\*/g, '');
  const length = sequence.length;
  const counts = countAminoAcids(sequence);
  const frequencies: Record<string, number> = {};
  for (const aa of PROTEIN_AA_ORDER) {
    frequencies[aa] = length === 0 ? 0 : ((counts[aa] ?? 0) / length) * 100;
  }

  let molecularWeight = 0;
  if (length > 0) {
    let sumFree = 0;
    for (const aa of sequence) {
      sumFree += RESIDUE_FREE_MASS[aa] ?? 0;
    }
    molecularWeight = sumFree - (length - 1) * WATER_MASS;
  }

  let pI = 0;
  if (length > 0) {
    let low = 4.05;
    let high = 12;
    for (let i = 0; i < 100 && high - low > 0.0001; i += 1) {
      const mid = (low + high) / 2;
      if (chargeAtPh(sequence, counts, mid) > 0) {
        low = mid;
      } else {
        high = mid;
      }
    }
    pI = (low + high) / 2;
  }

  const reduced = (counts.W ?? 0) * 5500 + (counts.Y ?? 0) * 1490;
  const oxidized = reduced + Math.floor((counts.C ?? 0) / 2) * 125;
  const abs01Reduced = molecularWeight > 0 ? reduced / molecularWeight : 0;
  const abs01Oxidized = molecularWeight > 0 ? oxidized / molecularWeight : 0;

  let instabilityIndex = 0;
  if (length > 0) {
    let score = 0;
    for (let i = 0; i < length - 1; i += 1) {
      const a = sequence[i];
      const b = sequence[i + 1];
      score += DIWV[a]?.[b] ?? 1;
    }
    instabilityIndex = (10 / length) * score;
  }

  const netCharge: NetChargePoint[] = [];
  for (let pH = 4; pH <= 10.0001; pH += 0.5) {
    netCharge.push({
      pH: Number(pH.toFixed(1)),
      charge: Number(chargeAtPh(sequence, counts, pH).toFixed(2)),
    });
  }

  return {
    sequence,
    length,
    molecularWeight,
    pI,
    extinctionReduced: reduced,
    extinctionOxidized: oxidized,
    abs01Reduced,
    abs01Oxidized,
    instabilityIndex,
    stable: instabilityIndex <= 40,
    counts,
    frequencies,
    netCharge,
    hasInternalStop,
  };
}

/** 摘要：前 4 + … + 后 4，末尾补一个 * 表示结束（与常见蛋白工具一致） */
export function proteinSummary(raw: string): string {
  const cleaned = cleanProtein(raw);
  const body = cleaned.endsWith('*') ? cleaned.slice(0, -1) : cleaned;
  if (body.length <= 8) {
    return `${body}*`;
  }
  return `${body.slice(0, 4)}…${body.slice(-4)}*`;
}

/** 供 UI 使用：带三字母名的频次表 */
export function frequencyRows(analysis: ProteinAnalysis): Array<{
  aa: string;
  name: string;
  count: number;
  percent: number;
}> {
  return PROTEIN_AA_ORDER.map((aa) => ({
    aa,
    name: threeLetter(aa),
    count: analysis.counts[aa] ?? 0,
    percent: analysis.frequencies[aa] ?? 0,
  }));
}

export { CHARGED };

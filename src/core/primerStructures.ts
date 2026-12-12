/**
 * 引物二级结构预测（纯函数）：同源二聚体 / 异源二聚体 / 发夹（单体）。
 *
 * 热力学口径全部来自 `core/tm.ts`，不另写一套数值：
 *   - SantaLucia 1998 统一最近邻参数 + 两端末端起始项（`duplexThermo`）；
 *   - 单价盐当量沿用 `effectiveSodiumMol`（Owczarzy 口径，含 dNTP 螯合 Mg²⁺）；
 *   - ΔS 再按 SantaLucia 熵盐校正：ΔS_salt = ΔS_1M + 0.368·(N−1)·ln[Na⁺]；
 *   - ΔG(T) = ΔH − T·ΔS（kcal/mol）。
 *
 * 温度按结构类型取：同源二聚体 / 发夹用该引物的 Tm，异源二聚体用两条 Tm 的平均值。
 *
 * 双链对齐模型：A（5′→3′）与 B（5′→3′）反向平行滑动比对，
 * 列号 colA(i) = i − aStart、colB(b) = bStart − b，于是配对碱基落在同一列，
 * `pairs` 恒为 `(aStart + m, bStart − m)`；`aStart / bStart` 即两条链在该结构左缘的索引偏移。
 */
import type { TmOptions } from '../types';
import { calculateTm, DEFAULT_TM_OPTIONS, duplexThermo, effectiveSodiumMol, round1 } from './tm';

export type PrimerStructureKind = 'homodimer' | 'heterodimer' | 'hairpin';

/** 一对配对碱基：a = A 链索引（发夹为单一序列），b = B 链索引 */
export interface StructureBasePair {
  a: number;
  b: number;
}

export interface PrimerStructure {
  kind: PrimerStructureKind;
  /** kcal/mol，1 位小数 */
  deltaG: number;
  /** ℃，计算 ΔG 所用的温度（该引物 Tm / 两条 Tm 平均值） */
  tm: number;
  /** 连续完全互补的碱基对数 */
  basePairs: number;
  /** 3′ 端连续配对碱基数（两条链各数一次，取较大值） */
  threePrimeOverlap: number;
  pairs: StructureBasePair[];
  /** A 链左缘碱基索引（配对起点） */
  aStart: number;
  /** 与 A[aStart] 同列的 B 链碱基索引 */
  bStart: number;
}

/** 最短连续完全互补长度（bp） */
export const MIN_PAIR_BP = 3;
/** 发夹环最短长度（nt） */
export const MIN_LOOP_NT = 3;
/** 发夹环最长长度（nt） */
export const MAX_LOOP_NT = 30;
/** 发夹茎最长长度（bp） */
export const MAX_STEM_BP = 12;
/** 发夹最多返回的结构条数（ΔG 最低的若干条） */
export const MAX_HAIRPINS = 10;

/** 序列过短 / 含简并碱基、算不出 Tm 时的兜底温度（℃） */
const FALLBACK_TM_C = 25;
/** SantaLucia 熵盐校正系数：ΔS += 0.368·(N−1)·ln[Na⁺] */
const SALT_ENTROPY_COEFF = 0.368;
const KELVIN = 273.15;

/** Watson-Crick 配对表（N / 简并碱基一律不配对，从而打断连续互补段） */
const BASE_PARTNER: Readonly<Record<string, string>> = { A: 'T', T: 'A', G: 'C', C: 'G' };

function isAcgtOnly(seq: string): boolean {
  return seq.length > 0 && /^[ACGT]+$/.test(seq);
}

function pairsWith(a: string, b: string): boolean {
  return BASE_PARTNER[a] === b;
}

/** 引物 Tm（℃）；算不出时回落到 25 ℃，保证 ΔG 仍有定义 */
function primerTm(seq: string, opts: TmOptions): number {
  const tm = calculateTm(seq, opts);
  return tm === null ? FALLBACK_TM_C : tm;
}

/** 3′ 端连续配对碱基数：从两条链各自的 3′ 末端（末位索引）往回数，取较大值 */
function threePrimeOverlap(
  pairs: readonly StructureBasePair[],
  lenA: number,
  lenB: number,
): number {
  const setA = new Set<number>();
  const setB = new Set<number>();
  for (const pair of pairs) {
    setA.add(pair.a);
    setB.add(pair.b);
  }
  let runA = 0;
  for (let i = lenA - 1; i >= 0 && setA.has(i); i -= 1) {
    runA += 1;
  }
  let runB = 0;
  for (let i = lenB - 1; i >= 0 && setB.has(i); i -= 1) {
    runB += 1;
  }
  return Math.max(runA, runB);
}

/**
 * 由一段连续互补区构造结构对象。
 * `duplex` 是 A 侧 5′→3′ 的一段连续序列（长度 = pairs.length），用它的 NN 累加量算 ΔH/ΔS。
 */
function buildStructure(
  kind: PrimerStructureKind,
  duplex: string,
  pairs: StructureBasePair[],
  aStart: number,
  bStart: number,
  tempC: number,
  lenA: number,
  lenB: number,
  opts: TmOptions,
): PrimerStructure | null {
  const n = pairs.length;
  const thermo = duplexThermo(duplex);
  if (thermo === null || n < 2) {
    return null;
  }
  const lnNa = Math.log(effectiveSodiumMol(opts));
  const dsSalt = thermo.ds + SALT_ENTROPY_COEFF * (n - 1) * lnNa;
  const deltaG = thermo.dh - (tempC + KELVIN) * (dsSalt / 1000);
  if (!Number.isFinite(deltaG)) {
    return null;
  }
  return {
    kind,
    deltaG: round1(deltaG),
    tm: round1(tempC),
    basePairs: n,
    threePrimeOverlap: threePrimeOverlap(pairs, lenA, lenB),
    pairs,
    aStart,
    bStart,
  };
}

// ---------------------------------------------------------------------------
// 双链（同源 / 异源二聚体）
// ---------------------------------------------------------------------------

interface DimerRun {
  /** A 链上连续互补段的起点索引 */
  a: number;
  /** 与 A[a] 同列的 B 链索引 */
  b: number;
  /** 连续互补长度 */
  n: number;
}

/**
 * 单个偏移下最长连续完全互补段（< MIN_PAIR_BP 返回 null）。
 * 列 c 上 A 索引为 c、B 索引为 `lenB − 1 − c + shift`。
 */
function longestRunAtShift(a: string, b: string, shift: number): DimerRun | null {
  const from = Math.max(0, shift);
  const to = Math.min(a.length - 1, b.length - 1 + shift);
  let best: DimerRun | null = null;
  let runStart = -1;
  for (let c = from; c <= to; c += 1) {
    const bi = b.length - 1 - c + shift;
    if (pairsWith(a[c], b[bi])) {
      if (runStart < 0) {
        runStart = c;
      }
      const n = c - runStart + 1;
      if (best === null || n > best.n) {
        best = { a: runStart, b: b.length - 1 - runStart + shift, n };
      }
    } else {
      runStart = -1;
    }
  }
  return best !== null && best.n >= MIN_PAIR_BP ? best : null;
}

/**
 * 同源二聚体的去重键：两条链是同一条序列，交换两条链得到的是同一个物理结构，
 * 因此把每对碱基归一成 (min, max) 再排序，镜像结构自然落到同一个键上。
 */
function homodimerKey(pairs: readonly StructureBasePair[]): string {
  return pairs
    .map((pair) => (pair.a <= pair.b ? `${pair.a}-${pair.b}` : `${pair.b}-${pair.a}`))
    .sort()
    .join(',');
}

function scanDimers(
  kind: 'homodimer' | 'heterodimer',
  seqA: string,
  seqB: string,
  tempC: number,
  opts: TmOptions,
): PrimerStructure[] {
  const a = seqA.toUpperCase();
  const b = seqB.toUpperCase();
  if (!isAcgtOnly(a) || !isAcgtOnly(b) || a.length < MIN_PAIR_BP || b.length < MIN_PAIR_BP) {
    return [];
  }
  const out: PrimerStructure[] = [];
  const seen = new Set<string>();
  for (let shift = -(b.length - 1); shift <= a.length - 1; shift += 1) {
    const run = longestRunAtShift(a, b, shift);
    if (run === null) {
      continue;
    }
    const pairs: StructureBasePair[] = [];
    for (let m = 0; m < run.n; m += 1) {
      pairs.push({ a: run.a + m, b: run.b - m });
    }
    const key =
      kind === 'homodimer' ? homodimerKey(pairs) : `${run.a}:${run.b}:${run.n}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const structure = buildStructure(
      kind,
      a.slice(run.a, run.a + run.n),
      pairs,
      run.a,
      run.b,
      tempC,
      a.length,
      b.length,
      opts,
    );
    if (structure !== null) {
      out.push(structure);
    }
  }
  out.sort((x, y) => x.deltaG - y.deltaG);
  return out;
}

/** 同源二聚体：一条序列与自身的反向互补全偏移比对，ΔG 按该引物 Tm 计算 */
export function findHomodimers(
  seq: string,
  opts: TmOptions = DEFAULT_TM_OPTIONS,
): PrimerStructure[] {
  const tC = primerTm(seq, opts);
  return scanDimers('homodimer', seq, seq, tC, opts);
}

/** 异源二聚体：两条引物反向平行全偏移比对，ΔG 按两条 Tm 的平均值计算 */
export function findHeterodimers(
  seqA: string,
  seqB: string,
  opts: TmOptions = DEFAULT_TM_OPTIONS,
): PrimerStructure[] {
  const tC = (primerTm(seqA, opts) + primerTm(seqB, opts)) / 2;
  return scanDimers('heterodimer', seqA, seqB, tC, opts);
}

// ---------------------------------------------------------------------------
// 发夹（单体）
// ---------------------------------------------------------------------------

interface HairpinCandidate {
  structure: PrimerStructure;
  /** 茎 3′ 半段的末端索引（用于「被更长茎包含」的去重） */
  stemEnd: number;
}

/** 茎是否连续完全互补：seq[i+m] 与 seq[j+k−1−m] 逐对配对 */
function stemComplementary(seq: string, i: number, j: number, k: number): boolean {
  for (let m = 0; m < k; m += 1) {
    if (!pairsWith(seq[i + m], seq[j + k - 1 - m])) {
      return false;
    }
  }
  return true;
}

/**
 * 发夹（单体）结构：茎 ≥ 3 bp、环 ≥ 3 nt、茎内连续完全互补。
 * 返回 ΔG 最低的若干条（去重：被更长且更稳定的茎完全包含的嵌套茎会被剔除）。
 */
export function findHairpins(
  seq: string,
  opts: TmOptions = DEFAULT_TM_OPTIONS,
): PrimerStructure[] {
  const s = seq.toUpperCase();
  if (!isAcgtOnly(s) || s.length < 2 * MIN_PAIR_BP + MIN_LOOP_NT) {
    return [];
  }
  const tC = primerTm(s, opts);
  const maxStem = Math.min(MAX_STEM_BP, Math.floor((s.length - MIN_LOOP_NT) / 2));
  const candidates: HairpinCandidate[] = [];
  for (let i = 0; i + 2 * MIN_PAIR_BP + MIN_LOOP_NT <= s.length; i += 1) {
    for (let k = MIN_PAIR_BP; k <= maxStem; k += 1) {
      for (let loop = MIN_LOOP_NT; loop <= MAX_LOOP_NT; loop += 1) {
        const j = i + k + loop;
        if (j + k > s.length) {
          break;
        }
        if (!stemComplementary(s, i, j, k)) {
          continue;
        }
        const pairs: StructureBasePair[] = [];
        for (let m = 0; m < k; m += 1) {
          pairs.push({ a: i + m, b: j + k - 1 - m });
        }
        const structure = buildStructure(
          'hairpin',
          s.slice(i, i + k),
          pairs,
          i,
          j + k - 1,
          tC,
          s.length,
          s.length,
          opts,
        );
        if (structure !== null) {
          candidates.push({ structure, stemEnd: j + k - 1 });
        }
      }
    }
  }
  candidates.sort((x, y) => x.structure.deltaG - y.structure.deltaG);
  const kept: HairpinCandidate[] = [];
  for (const candidate of candidates) {
    const nested = kept.some(
      (k) =>
        k.structure.aStart <= candidate.structure.aStart && k.stemEnd >= candidate.stemEnd,
    );
    if (nested) {
      continue;
    }
    kept.push(candidate);
    if (kept.length >= MAX_HAIRPINS) {
      break;
    }
  }
  return kept.map((candidate) => candidate.structure);
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

/** 结构列表里的最小 ΔG（kcal/mol）；空列表 → null */
export function minDeltaG(structures: readonly PrimerStructure[]): number | null {
  let min: number | null = null;
  for (const structure of structures) {
    if (min === null || structure.deltaG < min) {
      min = structure.deltaG;
    }
  }
  return min;
}

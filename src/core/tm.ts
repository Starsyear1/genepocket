/**
 * Tm 计算：SantaLucia 1998 统一最近邻 + Owczarzy 2004 单价盐校正（ARCHITECTURE §5.1）。
 *
 * 复杂度 O(n)。同一公式提供三种入口：
 *   - `calculateTm`           朴素逐条累加（参考实现，也用于单测互测）
 *   - `createTmPrefixIndex`   前缀和版本，任意窗口 Tm 为 O(1)（引物设计 100 ms 预算的前提）
 *   - `calculateTmDebug`      返回中间量便于对拍
 *
 * 校准记录（ARCHITECTURE §5.1「校准纪律」允许调整的三个口子之一：CT/4 口径）：
 *   对 _ref/tm-vectors.json 的 10 条黄金值对拍发现，**自互补序列也必须用 CT/4**。
 *   若按 `seq === revcomp(seq) → ln(CT)` 处理，GCGC×10 会算成 85.33（应 83.51）、
 *   ATAT×10 算成 24.26（应 22.43）、ACGTACGT 算成 20.83（应 16.74）。
 *   统一 CT/4 后 10/10 命中（误差 0.00 ℃），因此不引入自互补分支。
 */
import type { TmOptions } from '../types';

/** R：气体常数，cal/(mol·K) */
const R = 1.987;

export const DEFAULT_TM_OPTIONS: TmOptions = {
  primerConc: 0.25,
  // 常见 PCR 体系（Vazyme 2× Taq / Phanta Master Mix 按 1× 使用）的一价盐当量约 50 mM
  naConc: 50,
  mgConc: 0,
  dntpConc: 0,
};

interface Thermo {
  dh: number;
  ds: number;
}

/** SantaLucia 1998 统一最近邻参数（ΔH kcal/mol，ΔS cal/(mol·K)） */
const NN_PARAMS: Readonly<Record<string, Thermo>> = {
  AA: { dh: -7.9, ds: -22.2 },
  TT: { dh: -7.9, ds: -22.2 },
  AT: { dh: -7.2, ds: -20.4 },
  TA: { dh: -7.2, ds: -21.3 },
  CA: { dh: -8.5, ds: -22.7 },
  TG: { dh: -8.5, ds: -22.7 },
  GT: { dh: -8.4, ds: -22.4 },
  AC: { dh: -8.4, ds: -22.4 },
  CT: { dh: -7.8, ds: -21.0 },
  AG: { dh: -7.8, ds: -21.0 },
  GA: { dh: -8.2, ds: -22.2 },
  TC: { dh: -8.2, ds: -22.2 },
  CG: { dh: -10.6, ds: -27.2 },
  GC: { dh: -9.8, ds: -24.4 },
  GG: { dh: -8.0, ds: -19.9 },
  CC: { dh: -8.0, ds: -19.9 },
};

/** 末端起始项：G/C 端 {dh: 0.1, ds: -2.8}；A/T 端 {dh: 2.3, ds: 4.1}。两端各加一次 */
const INIT_GC: Thermo = { dh: 0.1, ds: -2.8 };
const INIT_AT: Thermo = { dh: 2.3, ds: 4.1 };

function initTerm(base: string): Thermo {
  return base === 'G' || base === 'C' ? INIT_GC : INIT_AT;
}

function isGc(base: string): boolean {
  return base === 'G' || base === 'C';
}

function isAcgt(base: string): boolean {
  return base === 'A' || base === 'C' || base === 'G' || base === 'T';
}

/** 有效单价盐浓度（mol/L）；非法输入回落到 50 mM 并 warn */
export function effectiveSodiumMol(opts: TmOptions): number {
  const na = opts.naConc;
  const mg = opts.mgConc;
  const dntp = opts.dntpConc;
  const freeMg = Math.max(0, (Number.isFinite(mg) ? mg : 0) - (Number.isFinite(dntp) ? dntp : 0));
  const eq = ((Number.isFinite(na) ? na : 50) + 120 * Math.sqrt(freeMg)) / 1000;
  if (!(eq > 0)) {
    // [Na+]eq <= 0 时不能说「没有盐」，用默认值并留痕，避免算出 -Infinity
    console.warn('[gp:tm] invalid salt concentration, fallback to 50 mM');
    return 0.05;
  }
  return eq;
}

/**
 * 由热力学累加量求 Tm（℃），未取整。
 * Tm_1M = 1000·ΔH / (ΔS + R·ln(CT/4))；随后 Owczarzy 单价盐校正。
 */
function tmFromThermo(
  dh: number,
  ds: number,
  gcCount: number,
  length: number,
  opts: TmOptions,
): number {
  const concUM = Number.isFinite(opts.primerConc) && opts.primerConc > 0 ? opts.primerConc : 0.25;
  const ct = concUM * 1e-6;
  const tm1 = (1000 * dh) / (ds + R * Math.log(ct / 4));
  const fGc = gcCount / length;
  const lnNa = Math.log(effectiveSodiumMol(opts));
  const inv = 1 / tm1 + (4.29 * fGc - 3.95) * 1e-5 * lnNa + 9.4e-6 * lnNa * lnNa;
  return 1 / inv - 273.15;
}

/** 一位小数 */
export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export interface TmDebug {
  tm: number | null;
  dh: number;
  ds: number;
  fGC: number;
  saltTerm: number;
}

/** 一条链（5′→3′）的最近邻累加结果 */
export interface ThermoAcc {
  /** kcal/mol，含两端末端起始项 */
  dh: number;
  /** cal/(mol·K)，含两端末端起始项 */
  ds: number;
  gc: number;
  length: number;
}

/**
 * 一条链（5′→3′）的最近邻累加量：SantaLucia 1998 统一 NN + 两端末端起始项。
 * 长度 < 2 或含非 ACGT → null。二级结构（发夹 / 二聚体）模块复用本函数取 ΔH/ΔS。
 */
export function duplexThermo(seq: string): ThermoAcc | null {
  const upper = seq.toUpperCase();
  if (upper.length < 2) {
    return null;
  }
  let dh = 0;
  let ds = 0;
  let gc = 0;
  for (let i = 0; i < upper.length; i += 1) {
    const base = upper[i];
    if (!isAcgt(base)) {
      // 含 N/简并碱基：宁可返回 null，也不给一个错数
      return null;
    }
    if (isGc(base)) {
      gc += 1;
    }
    if (i < upper.length - 1) {
      const nn = NN_PARAMS[upper.slice(i, i + 2)];
      if (nn === undefined) {
        return null;
      }
      dh += nn.dh;
      ds += nn.ds;
    }
  }
  const first = initTerm(upper[0]);
  const last = initTerm(upper[upper.length - 1]);
  dh += first.dh + last.dh;
  ds += first.ds + last.ds;
  return { dh, ds, gc, length: upper.length };
}

/** 朴素实现：逐条二核苷酸累加。作为前缀和版本的参考实现。 */
export function calculateTmNaive(seq: string, opts: TmOptions = DEFAULT_TM_OPTIONS): number | null {
  const acc = duplexThermo(seq);
  if (acc === null || acc.length < 8) {
    return null;
  }
  const raw = tmFromThermo(acc.dh, acc.ds, acc.gc, acc.length, opts);
  return Number.isFinite(raw) ? raw : null;
}

/** Tm（℃，1 位小数）；序列过短或含非 ACGT → null */
export function calculateTm(seq: string, opts: TmOptions = DEFAULT_TM_OPTIONS): number | null {
  const raw = calculateTmNaive(seq, opts);
  return raw === null ? null : round1(raw);
}

/** 带中间量的调试入口 */
export function calculateTmDebug(
  seq: string,
  opts: TmOptions = DEFAULT_TM_OPTIONS,
): TmDebug {
  const upper = seq.toUpperCase();
  const tm = calculateTmNaive(upper, opts);
  if (tm === null) {
    return { tm: null, dh: Number.NaN, ds: Number.NaN, fGC: Number.NaN, saltTerm: Number.NaN };
  }
  let dh = 0;
  let ds = 0;
  let gc = 0;
  for (let i = 0; i < upper.length; i += 1) {
    if (isGc(upper[i])) {
      gc += 1;
    }
    if (i < upper.length - 1) {
      const nn = NN_PARAMS[upper.slice(i, i + 2)];
      dh += nn.dh;
      ds += nn.ds;
    }
  }
  dh += initTerm(upper[0]).dh + initTerm(upper[upper.length - 1]).dh;
  ds += initTerm(upper[0]).ds + initTerm(upper[upper.length - 1]).ds;
  const fGC = gc / upper.length;
  const lnNa = Math.log(effectiveSodiumMol(opts));
  const saltTerm = (4.29 * fGC - 3.95) * 1e-5 * lnNa + 9.4e-6 * lnNa * lnNa;
  return { tm: round1(tm), dh, ds, fGC, saltTerm };
}

/** 前缀和 Tm 索引：任意窗口 [i, j) 的 Tm 为 O(1) */
export interface TmPrefixIndex {
  /** 索引覆盖的序列长度 */
  readonly length: number;
  /** 未取整的 Tm（℃），不可算 → null */
  tmRawOf(i: number, j: number): number | null;
  /** 1 位小数的 Tm（℃） */
  tmOf(i: number, j: number): number | null;
  /** 窗口 GC 计数（不含 N） */
  gcCountOf(i: number, j: number): number;
}

/**
 * 建前缀和：dhPrefix / dsPrefix（相邻二核苷酸累加）、gcPrefix、badPrefix。
 * 窗口 [i, j) 的 NN 总和 = dhPrefix[j-1] - dhPrefix[i]，再加两端 init 项。
 */
export function createTmPrefixIndex(
  seq: string,
  opts: TmOptions = DEFAULT_TM_OPTIONS,
): TmPrefixIndex {
  const upper = seq.toUpperCase();
  const n = upper.length;
  const dhPrefix = new Float64Array(n + 1);
  const dsPrefix = new Float64Array(n + 1);
  const gcPrefix = new Int32Array(n + 1);
  const badPrefix = new Int32Array(n + 1);

  for (let i = 0; i < n; i += 1) {
    const base = upper[i];
    const good = isAcgt(base);
    gcPrefix[i + 1] = gcPrefix[i] + (isGc(base) ? 1 : 0);
    badPrefix[i + 1] = badPrefix[i] + (good ? 0 : 1);
    if (i < n - 1 && good && isAcgt(upper[i + 1])) {
      const nn = NN_PARAMS[upper.slice(i, i + 2)];
      dhPrefix[i + 1] = dhPrefix[i] + nn.dh;
      dsPrefix[i + 1] = dsPrefix[i] + nn.ds;
    } else {
      dhPrefix[i + 1] = dhPrefix[i];
      dsPrefix[i + 1] = dsPrefix[i];
    }
  }

  const gcCountOf = (i: number, j: number): number => {
    const a = Math.max(0, Math.min(n, i));
    const b = Math.max(a, Math.min(n, j));
    return gcPrefix[b] - gcPrefix[a];
  };

  const tmRawOf = (i: number, j: number): number | null => {
    const a = Math.max(0, Math.min(n, i));
    const b = Math.max(a, Math.min(n, j));
    const length = b - a;
    if (length < 8) {
      return null;
    }
    if (badPrefix[b] - badPrefix[a] > 0) {
      return null;
    }
    const dh = dhPrefix[b - 1] - dhPrefix[a] + initTerm(upper[a]).dh + initTerm(upper[b - 1]).dh;
    const ds = dsPrefix[b - 1] - dsPrefix[a] + initTerm(upper[a]).ds + initTerm(upper[b - 1]).ds;
    const raw = tmFromThermo(dh, ds, gcPrefix[b] - gcPrefix[a], length, opts);
    return Number.isFinite(raw) ? raw : null;
  };

  return {
    length: n,
    tmRawOf,
    tmOf: (i: number, j: number): number | null => {
      const raw = tmRawOf(i, j);
      return raw === null ? null : round1(raw);
    },
    gcCountOf,
  };
}

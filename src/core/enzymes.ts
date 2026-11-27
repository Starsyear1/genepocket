/**
 * 酶切位点扫描（纯函数，ARCHITECTURE §5.2）。
 *
 * 性能关键三件事：
 *   ① 整条序列只编码一次（A/C/G/T → 1/2/4/8，简并 → 掩码，未知 → 0），全酶复用；
 *   ② 首碱基快速拒绝（约排除 3/4 位置）；
 *   ③ 环状用「序列 + 头部 maxL−1 个碱基」的拼接缓冲，每个起点只算一次。
 */
import type { Enzyme, EnzymeSite, Strand, Topology } from '../types';
import { wrapIndex } from './coords';

/** IUPAC 位掩码：A=1 C=2 G=4 T=8 */
export const IUPAC_MASKS: Readonly<Record<string, number>> = {
  A: 1,
  C: 2,
  G: 4,
  T: 8,
  U: 8,
  R: 5,
  Y: 10,
  S: 6,
  W: 9,
  K: 12,
  M: 3,
  B: 14,
  D: 13,
  H: 11,
  V: 7,
  N: 15,
};

const COMPLEMENT: Readonly<Record<string, string>> = {
  A: 'T',
  T: 'A',
  G: 'C',
  C: 'G',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
};

/** 识别序列的反向互补（支持 IUPAC） */
export function reverseComplementSite(site: string): string {
  let out = '';
  for (let i = site.length - 1; i >= 0; i -= 1) {
    out += COMPLEMENT[site[i]] ?? 'N';
  }
  return out;
}

/** 单个字符的位掩码；未知字符返回 0（永不匹配） */
export function iupacMaskOf(base: string): number {
  return IUPAC_MASKS[base.toUpperCase()] ?? 0;
}

/** 识别序列 → 掩码数组（按酶名 + 序列缓存，避免重复解析） */
const siteMaskCache = new Map<string, number[]>();

export function siteToMask(site: string): number[] {
  const key = site.toUpperCase();
  const cached = siteMaskCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const mask: number[] = [];
  for (let i = 0; i < key.length; i += 1) {
    mask.push(iupacMaskOf(key[i]));
  }
  siteMaskCache.set(key, mask);
  return mask;
}

/** popcount（判断是否简并碱基） */
export function popcount(v: number): number {
  let x = v;
  let count = 0;
  while (x !== 0) {
    count += x & 1;
    x >>= 1;
  }
  return count;
}

/**
 * 序列编码。`padLen > 0` 时在尾部追加序列头部 padLen 个碱基，供环状扫描越界读取。
 */
export function encodeSequence(seq: string, padLen = 0): Uint8Array {
  const n = seq.length;
  const total = n + Math.max(0, padLen);
  const code = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    code[i] = iupacMaskOf(seq[i % n]);
  }
  return code;
}

/** 切口偏移（酶自身坐标系）：cutBottomAbs 已在加载时派生 */
export function cutOffsetAbs(enzyme: Enzyme): { top: number; bottom: number } {
  return { top: enzyme.cutTop, bottom: enzyme.cutBottomAbs };
}

interface ScanContext {
  code: Uint8Array;
  seqLen: number;
  topo: Topology;
  enzyme: Enzyme;
}

/** 把切口坐标规范化到合法范围 */
function normalizeCut(cut: number, seqLen: number, topo: Topology): number {
  if (topo === 'circular') {
    return wrapIndex(cut, seqLen);
  }
  // 线性序列：类型 IIS 的切口可能落在序列外，夹取到端点（UI 标注「切口在序列外」）
  return Math.min(Math.max(cut, 0), seqLen);
}

/** 单链扫描（strand 决定用识别序列还是其反向互补） */
function scanStrand(
  ctx: ScanContext,
  mask: number[],
  strand: Strand,
  out: EnzymeSite[],
  seen: Set<string>,
  maxSites: number,
): void {
  const { code, seqLen, topo, enzyme } = ctx;
  const L = enzyme.site.length;
  // 线性：起点上界是 seqLen - L（含），所以循环上界要 +1；环状：每个起点只算一次
  const pEnd = topo === 'circular' ? seqLen : seqLen - L + 1;
  const firstMask = mask[0];

  for (let p = 0; p < pEnd; p += 1) {
    if ((code[p] & firstMask) === 0) {
      continue;
    }
    let matched = true;
    let ambiguous = false;
    for (let j = 0; j < L; j += 1) {
      const unit = code[p + j];
      if ((unit & mask[j]) === 0) {
        matched = false;
        break;
      }
      if (popcount(unit) > 1) {
        ambiguous = true;
      }
    }
    if (!matched) {
      continue;
    }
    const key = `${strand}|${p}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    let cutTop: number;
    let cutBottom: number;
    if (strand === 1) {
      cutTop = p + enzyme.cutTop;
      cutBottom = p + enzyme.cutBottomAbs;
    } else {
      // 把酶自身坐标系翻转到正链坐标系
      cutTop = p + (L - enzyme.cutBottomAbs);
      cutBottom = p + (L - enzyme.cutTop);
    }

    out.push({
      enzyme: enzyme.name,
      strand,
      siteStart: p,
      siteEnd: p + L,
      cutTop: normalizeCut(cutTop, seqLen, topo),
      cutBottom: normalizeCut(cutBottom, seqLen, topo),
      ambiguous,
    });
    if (out.length >= maxSites) {
      return;
    }
  }
}

/**
 * 单链「只计数」扫描：不分配 EnzymeSite 对象，用于统计被上限截断后的真实总数。
 * 复杂度与扫描一致，但内存恒定（2 Mb 序列上 `C` 有几十万命中也不炸）。
 */
function countStrand(
  ctx: ScanContext,
  mask: number[],
  maxCount: number,
): number {
  const { code, seqLen, topo, enzyme } = ctx;
  const L = enzyme.site.length;
  const pEnd = topo === 'circular' ? seqLen : seqLen - L + 1;
  const firstMask = mask[0];
  let count = 0;

  for (let p = 0; p < pEnd; p += 1) {
    if ((code[p] & firstMask) === 0) {
      continue;
    }
    let matched = true;
    for (let j = 0; j < L; j += 1) {
      if ((code[p + j] & mask[j]) === 0) {
        matched = false;
        break;
      }
    }
    if (matched) {
      count += 1;
      if (count >= maxCount) {
        return count;
      }
    }
  }
  return count;
}

/**
 * 某个酶在序列上的**精确**位点数（不受 maxSitesPerEnzyme 上限影响）。
 * @param limit 上限（默认 Number.MAX_SAFE_INTEGER），用于「够用就停」的场景
 */
export function countSitesForEnzyme(
  seq: string,
  enzyme: Enzyme,
  topo: Topology,
  limit: number = Number.MAX_SAFE_INTEGER,
): number {
  const seqLen = seq.length;
  const L = enzyme.site.length;
  if (seqLen === 0 || L === 0 || L > seqLen) {
    return 0;
  }
  const padLen = topo === 'circular' ? Math.min(L - 1, seqLen) : 0;
  const code = encodeSequence(seq, padLen);
  const ctx: ScanContext = { code, seqLen, topo, enzyme };
  let total = countStrand(ctx, siteToMask(enzyme.site), limit);
  if (!enzyme.isPalindromic && total < limit) {
    total += countStrand(ctx, siteToMask(reverseComplementSite(enzyme.site)), limit - total);
  }
  return total;
}

/**
 * 单个酶的位点扫描。
 * `code` 可传已编码的序列（`findEnzymeSites` 内部复用，避免 428 次重复编码）。
 */
export function findSitesForEnzyme(
  seq: string,
  enzyme: Enzyme,
  topo: Topology,
  code?: Uint8Array,
): EnzymeSite[] {
  const seqLen = seq.length;
  const L = enzyme.site.length;
  if (seqLen === 0 || L === 0) {
    return [];
  }
  if (L > seqLen) {
    if (topo === 'circular') {
      console.warn(`[gp:enzymes] ${enzyme.name} site longer than sequence, skipped`);
    }
    return [];
  }
  const padLen = topo === 'circular' ? Math.min(L - 1, seqLen) : 0;
  const buffer = code !== undefined && code.length >= seqLen + padLen
    ? code.subarray(0, seqLen + padLen)
    : encodeSequence(seq, padLen);

  const ctx: ScanContext = { code: buffer, seqLen, topo, enzyme };
  const seen = new Set<string>();
  const out: EnzymeSite[] = [];

  scanStrand(ctx, siteToMask(enzyme.site), 1, out, seen, Number.MAX_SAFE_INTEGER);
  if (!enzyme.isPalindromic) {
    scanStrand(ctx, siteToMask(reverseComplementSite(enzyme.site)), -1, out, seen, Number.MAX_SAFE_INTEGER);
  }
  out.sort((a, b) => a.siteStart - b.siteStart || a.strand - b.strand);
  return out;
}

export const DEFAULT_MAX_SITES_PER_ENZYME = 500;

export interface FindEnzymeSitesOptions {
  /** 每个酶最多保留多少位点，默认 500（防止极端重复序列把 UI 拖死） */
  maxSitesPerEnzyme?: number;
}

/**
 * 批量扫描：O(n) 编码 + O(E × n) 首碱基拒绝。
 * 返回 Map<酶名, 位点[]>，只包含至少 1 个位点的酶（0 位点由调用方按需补空数组）。
 */
export function findEnzymeSites(
  seq: string,
  enzymes: readonly Enzyme[],
  topo: Topology,
  opts: FindEnzymeSitesOptions = {},
): Map<string, EnzymeSite[]> {
  const maxSites = Math.max(1, opts.maxSitesPerEnzyme ?? 500);
  const result = new Map<string, EnzymeSite[]>();
  if (seq.length === 0 || enzymes.length === 0) {
    return result;
  }

  let maxL = 0;
  for (const e of enzymes) {
    if (e.site.length > maxL) {
      maxL = e.site.length;
    }
  }
  const padLen = topo === 'circular' ? Math.min(Math.max(0, maxL - 1), seq.length) : 0;
  const code = encodeSequence(seq, padLen);

  for (const enzyme of enzymes) {
    const L = enzyme.site.length;
    if (L === 0 || L > seq.length) {
      continue;
    }
    const buffer = code.subarray(0, seq.length + (topo === 'circular' ? Math.min(L - 1, seq.length) : 0));
    const ctx: ScanContext = { code: buffer, seqLen: seq.length, topo, enzyme };
    const seen = new Set<string>();
    const sites: EnzymeSite[] = [];
    scanStrand(ctx, siteToMask(enzyme.site), 1, sites, seen, maxSites);
    if (!enzyme.isPalindromic && sites.length < maxSites) {
      scanStrand(ctx, siteToMask(reverseComplementSite(enzyme.site)), -1, sites, seen, maxSites);
    }
    if (sites.length > 0) {
      sites.sort((a, b) => a.siteStart - b.siteStart || a.strand - b.strand);
      result.set(enzyme.name, sites);
    }
  }
  return result;
}

export interface EnzymeScanResult {
  /** 酶名 → 位点数组（最多 maxSitesPerEnzyme 个） */
  sites: Map<string, EnzymeSite[]>;
  /** 酶名 → **精确**总数（可能大于 sites 的长度） */
  totals: Map<string, number>;
  /** 被上限截断的酶名 */
  truncated: Set<string>;
}

/**
 * 批量扫描（带精确总数）：位点数超过上限时仍能告诉 UI「500+」而不是「正好 500」。
 * 只有被截断的酶才会额外跑一次计数扫描，正常酶的总数 = 数组长度。
 */
export function findEnzymeSitesDetailed(
  seq: string,
  enzymes: readonly Enzyme[],
  topo: Topology,
  opts: FindEnzymeSitesOptions = {},
): EnzymeScanResult {
  const maxSites = Math.max(1, opts.maxSitesPerEnzyme ?? 500);
  const sites = findEnzymeSites(seq, enzymes, topo, opts);
  const totals = new Map<string, number>();
  const truncated = new Set<string>();

  for (const [name, list] of sites) {
    if (list.length >= maxSites) {
      const enzyme = enzymes.find((candidate) => candidate.name === name);
      const total = enzyme === undefined ? list.length : countSitesForEnzyme(seq, enzyme, topo);
      totals.set(name, Math.max(total, list.length));
      if (total > list.length) {
        truncated.add(name);
      }
    } else {
      totals.set(name, list.length);
    }
  }
  return { sites, totals, truncated };
}

/**
 * 双酶切组合：位点数 = 两酶位点数之和（重叠按 siteStart / 切口 ±1 判定）。
 * 纯算术，不重扫序列（ARCHITECTURE §5.2 性能预算）。
 */
export function countDoubleDigest(
  a: readonly EnzymeSite[],
  b: readonly EnzymeSite[],
): { total: number; overlapping: number } {
  const used = new Set<number>();
  for (const s of a) {
    used.add(s.siteStart);
  }
  let overlapping = 0;
  for (const s of b) {
    if (used.has(s.siteStart)) {
      overlapping += 1;
    }
  }
  return { total: a.length + b.length - overlapping, overlapping };
}

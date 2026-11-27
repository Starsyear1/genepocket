/**
 * 引物设计（纯函数，ARCHITECTURE §5.3）。
 *
 * 性能钥匙：对候选窗口建 Tm 前缀和，「任意长度 Tm」变成 O(1)，
 * 于是 400 条候选 × 8 种长度的筛选只是几千次加减法。
 */
import type {
  CandidatePrimer,
  Primer,
  PrimerDesignResult,
  PrimerPair,
  PrimerParams,
  PrimerWarning,
  Range,
  RelaxHint,
  Strand,
  TmOptions,
  Topology,
} from '../types';
import { linearize, rangeLength } from './coords';
import { nowMs } from './format';
import { hasHomopolymer, longestComplementaryRun, reverseComplement } from './seq';
import { createTmPrefixIndex, DEFAULT_TM_OPTIONS, round1 } from './tm';

export const DEFAULT_PRIMER_PARAMS: PrimerParams = {
  lenMin: 18,
  lenMax: 25,
  tmMin: 57,
  tmMax: 63,
  gcMin: 40,
  gcMax: 60,
  productMin: 100,
  productMax: 2000,
};

/** 每侧候选上限（超额按 |Tm − 区间中点| 升序取前 N） */
const MAX_CANDIDATES_PER_SIDE = 400;
/** 配对评估上限，防 400×400 组合爆掉 */
const MAX_PAIR_EVALUATIONS = 20000;
/** 没有可放大的钳位阈值：3′ 端最后 3 个碱基至少 1 个 G/C */
const WEAK_CLAMP_WINDOW = 3;

export interface PrimerDesignInput {
  /** 已清洗大写序列 */
  seq: string;
  topo: Topology;
  /** 目标区间（0-based 半开，环状可跨原点） */
  region: Range;
  params: PrimerParams;
  tmOpts: TmOptions;
  /** 默认 20 */
  maxPairs?: number;
  /** forward/reverse 各自从区间两端向内搜索的最大距离，默认 120 */
  scanWindow?: number;
}

/** 发夹茎长（4..6 且环 >= 3）；无发夹返回 0 */
export function hairpinStem(seq: string): number {
  const s = seq.toUpperCase();
  let best = 0;
  for (let i = 0; i + 8 <= s.length; i += 1) {
    for (let loop = 3; loop <= 8; loop += 1) {
      for (let k = 4; k <= 6; k += 1) {
        const j = i + k + loop;
        if (j + k > s.length) {
          break;
        }
        if (s.slice(i, i + k) === reverseComplement(s.slice(j, j + k))) {
          if (k > best) {
            best = k;
          }
        }
      }
    }
  }
  return best;
}

/** 自身二聚体：自身与自身反向互补滑动，最长互补连续（>= 5 视为警示） */
export function selfDimerRun(seq: string): number {
  return longestComplementaryRun(seq, seq, 10);
}

/** 3′ 端二聚体：两条引物末 8 bp 的反向互补最长连续 */
export function endDimerRun(forward: string, reverse: string): number {
  const a = forward.slice(-8).toUpperCase();
  const b = reverse.slice(-8).toUpperCase();
  return longestComplementaryRun(a, b, 8);
}

/** 单条引物的警示列表（不含 endDimer，配对时才补） */
export function detectPrimerWarnings(sequence: string): PrimerWarning[] {
  const warnings: PrimerWarning[] = [];
  if (hasHomopolymer(sequence, 5)) {
    warnings.push('homopolymer');
  }
  const last3 = sequence.slice(-3).toUpperCase();
  if (!/[GC]/.test(last3)) {
    warnings.push('gcClampWeak');
  }
  if (last3.length === 3 && /^[GC]{3}$/.test(last3)) {
    warnings.push('gcClampHeavy');
  }
  if (hairpinStem(sequence) > 0) {
    warnings.push('hairpin');
  }
  if (selfDimerRun(sequence) >= 5) {
    warnings.push('selfDimer');
  }
  return warnings;
}

interface InternalCandidate {
  start: number;
  end: number;
  localStart: number;
  localEnd: number;
  sequence: string;
  tm: number;
  gc: number;
  len: number;
  strand: Strand;
  clampOk: boolean;
}

function clampScore(score: number): number {
  return Math.min(100, Math.max(0, Math.round(score)));
}

/** 打分（公式写死，可解释、可测） */
export function scorePair(
  forward: CandidatePrimer,
  reverse: CandidatePrimer,
  warnings: readonly PrimerWarning[],
): number {
  const tmDelta = Math.abs(forward.tm - reverse.tm);
  const lenPenalty = Math.abs(forward.len - 20) + Math.abs(reverse.len - 20);
  const gcPenalty = Math.abs(forward.gc - 50) + Math.abs(reverse.gc - 50);
  const score = 100 - 2.5 * tmDelta - 0.5 * lenPenalty - 0.4 * gcPenalty - 6 * warnings.length;
  return clampScore(score);
}

/** 候选 → 可写入文档的 Primer（T15「写入注释」用） */
export function candidateToPrimer(cand: CandidatePrimer, color: string): Primer {
  const prefix = cand.strand === 1 ? 'F' : 'R';
  return {
    id: `primer-${cand.strand === 1 ? 'f' : 'r'}-${cand.start}-${cand.len}-${Math.random().toString(36).slice(2, 8)}`,
    name: `${prefix}-primer-${cand.start + 1}`,
    sequence: cand.sequence,
    bindStart: cand.start,
    bindEnd: cand.end,
    strand: cand.strand,
    tm: cand.tm,
    color,
    createdAt: Date.now(),
  };
}

/**
 * 设计引物。返回按 score 降序的配对（最多 maxPairs 条）。
 */
export function designPrimers(input: PrimerDesignInput): PrimerDesignResult {
  const t0 = nowMs();
  const { topo, params, tmOpts = DEFAULT_TM_OPTIONS } = input;
  // 导入序列可能保留小写；引物设计一律按大写模板计算
  const seq = input.seq.toUpperCase();
  const maxPairs = Math.max(1, input.maxPairs ?? 20);
  const scanWindow = Math.max(1, input.scanWindow ?? 120);
  const relaxedHints: PrimerDesignResult['relaxedHints'] = [];

  const regionLen = rangeLength(input.region, seq.length, topo);
  if (regionLen < 60) {
    return {
      pairs: [],
      relaxedHints: [{ param: 'region', suggested: { min: 60, max: regionLen } }],
      regionTooShort: true,
      evaluatedPairs: 0,
      elapsedMs: nowMs() - t0,
    };
  }
  if (regionLen < params.productMin) {
    // 区间比最小产物还短：只能把产物下限降到区间长度
    relaxedHints.push({
      param: 'product',
      suggested: { min: regionLen, max: Math.max(params.productMin, regionLen) },
    });
  }

  const window = linearize(seq, input.region.start, regionLen, topo);
  const windowSeq = window.seq;
  const R = windowSeq.length;
  const tmIndex = createTmPrefixIndex(windowSeq, tmOpts);
  const tmCenter = (params.tmMin + params.tmMax) / 2;

  /** 评估一个局部窗口 [s, e)，通过硬性过滤则返回候选 */
  const evaluate = (s: number, e: number, strand: Strand): InternalCandidate | null => {
    const len = e - s;
    if (len < params.lenMin || len > params.lenMax) {
      return null;
    }
    const tm = tmIndex.tmRawOf(s, e);
    if (tm === null || tm < params.tmMin || tm > params.tmMax) {
      return null;
    }
    const gcCount = tmIndex.gcCountOf(s, e);
    const gc = (gcCount / len) * 100;
    if (gc < params.gcMin || gc > params.gcMax) {
      return null;
    }
    const raw = windowSeq.slice(s, e);
    if (hasHomopolymer(raw, 5)) {
      return null;
    }
    // 自检断言：候选序列必须与窗口片段逐字符对应，防坐标错（§5.3 ③-6）
    const forwardSeq = strand === 1 ? raw : reverseComplement(raw);
    const expected = strand === 1 ? windowSeq.slice(s, e) : reverseComplement(windowSeq.slice(s, e));
    if (forwardSeq !== expected) {
      console.warn('[gp:primers] candidate sequence mismatch at', s, e);
      return null;
    }
    // 3′ 端碱基：forward = 窗口右端；reverse = 窗口左端（因为引物自身 5'→3' 是反向互补）
    const threePrime = strand === 1 ? windowSeq[e - 1] : windowSeq[s];
    const clampOk = threePrime === 'G' || threePrime === 'C';
    const start = window.toDoc(s);
    return {
      start,
      end: start + len,
      localStart: s,
      localEnd: e,
      sequence: forwardSeq,
      tm: round1(tm),
      gc: round1(gc),
      len,
      strand,
      clampOk,
    };
  };

  /** 生成一侧候选；`allowWeakClamp=false` 时强制 GC clamp */
  const generateSide = (strand: Strand, allowWeakClamp: boolean): InternalCandidate[] => {
    const out: InternalCandidate[] = [];
    const minLen = Math.max(8, params.lenMin);
    const maxLen = Math.min(40, params.lenMax);
    if (strand === 1) {
      const sMax = Math.min(R - params.productMin, scanWindow);
      for (let s = 0; s <= sMax; s += 1) {
        for (let len = minLen; len <= maxLen; len += 1) {
          const e = s + len;
          if (e > R) {
            break;
          }
          const cand = evaluate(s, e, 1);
          if (cand === null) {
            continue;
          }
          if (!cand.clampOk) {
            if (!allowWeakClamp) {
              continue;
            }
            // 弱钳位：最后 3 个碱基里至少 1 个 G/C，否则丢弃（避免 3′ 端纯 AT）
            const last3 = cand.sequence.slice(-WEAK_CLAMP_WINDOW);
            if (!/[GC]/.test(last3)) {
              continue;
            }
          }
          out.push(cand);
        }
      }
    } else {
      /**
       * 反向引物不能只从区间尾部往回扫：那会让「产物长度」恒等于整个区间长度，
       * 于是整段 4.7 kb 质粒永远凑不出 100–2000 bp 的产物（P0）。
       * 正确范围：正向引物起点最大为 `fwdMaxStart`，因此反向引物终点
       * 落在 [productMin, fwdMaxStart + productMax] 内就能配出合法产物。
       */
      const fwdMaxStart = Math.min(Math.max(0, R - params.productMin), scanWindow);
      const eMax = Math.min(R, fwdMaxStart + params.productMax);
      const eMin = Math.max(minLen, params.productMin);
      for (let e = eMin; e <= eMax; e += 1) {
        for (let len = minLen; len <= maxLen; len += 1) {
          const s = e - len;
          if (s < 0) {
            continue;
          }
          const cand = evaluate(s, e, -1);
          if (cand === null) {
            continue;
          }
          if (!cand.clampOk) {
            if (!allowWeakClamp) {
              continue;
            }
            const last3 = cand.sequence.slice(-WEAK_CLAMP_WINDOW);
            if (!/[GC]/.test(last3)) {
              continue;
            }
          }
          out.push(cand);
        }
      }
    }
    return out;
  };

  /** 超额时按 |Tm − 中点| 升序保留前 N 条 */
  const capSide = (list: InternalCandidate[]): InternalCandidate[] => {
    if (list.length <= MAX_CANDIDATES_PER_SIDE) {
      return list;
    }
    const sorted = [...list].sort(
      (a, b) => Math.abs(a.tm - tmCenter) - Math.abs(b.tm - tmCenter),
    );
    const kept = sorted.slice(0, MAX_CANDIDATES_PER_SIDE);
    // 只按 Tm 截断会丢掉区间两端（尤其反向引物末端），导致「覆盖不到区间末尾」。
    // 额外保留两个端点候选（最靠左/最靠右），保证候选覆盖整段区间。
    const edge = (pick: (a: InternalCandidate, b: InternalCandidate) => boolean): InternalCandidate => {
      let best = sorted[0];
      for (const candidate of sorted) {
        if (pick(candidate, best)) {
          best = candidate;
        }
      }
      return best;
    };
    const leftMost = edge((a, b) => a.localStart < b.localStart);
    const rightMost = edge((a, b) => a.localEnd > b.localEnd);
    for (const extra of [leftMost, rightMost]) {
      if (!kept.includes(extra)) {
        kept.pop();
        kept.push(extra);
      }
    }
    return kept;
  };

  // 降级顺序写死：先放宽 GC clamp，再（无候选时）放宽提示。Tm/长度不放宽。
  let forwards = generateSide(1, false);
  let reverses = generateSide(-1, false);
  if (forwards.length === 0) {
    forwards = generateSide(1, true);
  }
  if (reverses.length === 0) {
    reverses = generateSide(-1, true);
  }
  forwards = capSide(forwards);
  reverses = capSide(reverses);

  const toPublic = (c: InternalCandidate): CandidatePrimer => {
    const warnings = detectPrimerWarnings(c.sequence);
    if (!c.clampOk && !warnings.includes('gcClampWeak')) {
      warnings.push('gcClampWeak');
    }
    return {
      start: c.start,
      end: c.end,
      sequence: c.sequence,
      tm: c.tm,
      gc: c.gc,
      len: c.len,
      strand: c.strand,
      warnings,
    };
  };

  // 警示（发夹/二聚体）是 O(L²·k) 的，必须每条候选只算一次；
  // 放进配对循环里会让 2×10⁴ 组合 × 2 次 O(L²) 直接吃掉秒级预算。
  const publicCache = new Map<InternalCandidate, CandidatePrimer>();
  const toPublicCached = (c: InternalCandidate): CandidatePrimer => {
    const hit = publicCache.get(c);
    if (hit !== undefined) {
      return hit;
    }
    const value = toPublic(c);
    publicCache.set(c, value);
    return value;
  };

  // 配对：reverses 按 end 升序，用二分把有效比较压到 ~2×10⁴
  const reversesByEnd = [...reverses].sort((a, b) => a.localEnd - b.localEnd);
  const ends = reversesByEnd.map((c) => c.localEnd);
  const lowerBound = (value: number): number => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  };
  const upperBound = (value: number): number => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] <= value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  };

  const pairs: PrimerPair[] = [];
  let evaluatedPairs = 0;
  outer: for (const f of forwards) {
    const lo = lowerBound(f.localStart + params.productMin);
    const hi = upperBound(f.localStart + params.productMax);
    for (let i = lo; i < hi; i += 1) {
      const r = reversesByEnd[i];
      if (f.localStart >= r.localStart) {
        continue;
      }
      const size = r.localEnd - f.localStart;
      if (size < params.productMin || size > params.productMax) {
        continue;
      }
      evaluatedPairs += 1;
      if (evaluatedPairs > MAX_PAIR_EVALUATIONS) {
        break outer;
      }
      const fPublic = toPublicCached(f);
      /**
       * 环状跨原点时 `window.toDoc` 会把坐标取模回 [0,len)，直接沿用会出现
       * `bindStart > bindEnd`、`productEnd - productStart` 为负的非法产物。
       * 因此统一按「产物帧」输出：productStart + size 单调递增，坐标可 > seqLength 表示跨原点
       * （与 Feature 的跨原点表示一致）。
       */
      const rBase = toPublicCached(r);
      let rStart = f.start + size - rBase.len;
      let rEnd = f.start + size;
      // 归一化：start 必须落在 [0, len)；end 允许 > len 表示跨原点（与 Feature 一致）
      if (rStart >= seq.length) {
        rStart -= seq.length;
        rEnd -= seq.length;
      }
      const rPublic: CandidatePrimer = { ...rBase, start: rStart, end: rEnd };
      const warnings: PrimerWarning[] = [...fPublic.warnings, ...rPublic.warnings];
      if (endDimerRun(fPublic.sequence, rPublic.sequence) >= 4) {
        warnings.push('endDimer');
      }
      const uniqueWarnings = [...new Set(warnings)];
      const score = scorePair(fPublic, rPublic, uniqueWarnings);
      pairs.push({
        id: `pair-${f.start}-${r.end}-${pairs.length}`,
        score,
        forward: fPublic,
        reverse: rPublic,
        productStart: f.start,
        productEnd: f.start + size,
        productSize: size,
        tmDelta: round1(Math.abs(fPublic.tm - rPublic.tm)),
        warnings: uniqueWarnings,
      });
    }
  }

  pairs.sort((a, b) => b.score - a.score || a.productSize - b.productSize);
  const top = pairs.slice(0, maxPairs);

  if (top.length === 0) {
    relaxedHints.push(
      { param: 'tm', suggested: { min: params.tmMin - 4, max: params.tmMax + 4 } },
      { param: 'gc', suggested: { min: params.gcMin - 10, max: params.gcMax + 10 } },
      { param: 'len', suggested: { min: params.lenMin - 3, max: params.lenMax + 3 } },
      {
        param: 'product',
        suggested: {
          min: Math.min(params.productMin, regionLen),
          max: Math.min(params.productMax, Math.max(params.productMin, regionLen)),
        },
      },
    );
  }

  return {
    pairs: top,
    relaxedHints,
    regionTooShort: false,
    evaluatedPairs,
    elapsedMs: nowMs() - t0,
  };
}

// ---------------------------------------------------------------------------
// 扩增片段引物设计（新页面：粘贴序列 / 全长 / 内部固定长度）
// ---------------------------------------------------------------------------

export type AmpliconMode = 'full' | 'internal';

export interface AmpliconDesignInput {
  /** 待扩增的目标序列（已清洗大写；线性处理） */
  seq: string;
  params: PrimerParams;
  tmOpts: TmOptions;
  /** full = 从两端设计（产物 = 整段）；internal = 内部固定长度产物 */
  mode: AmpliconMode;
  /** internal 模式的固定产物长度 */
  productLength?: number;
  /** 默认 20 */
  maxPairs?: number;
}

export interface AmpliconDesignResult {
  /** 坐标均为目标序列内部坐标（0-based） */
  pairs: PrimerPair[];
  relaxedHints: RelaxHint[];
  targetLength: number;
  /** 实际使用的产物长度 */
  productLength: number;
  evaluatedPairs: number;
  elapsedMs: number;
}

/** 内部模式最多扫描的窗口数（均匀采样，避免长序列卡顿） */
const MAX_AMPLICON_WINDOWS = 1200;
/** 每个窗口保留的左右候选数 */
const SIDE_KEEP = 3;
/** 进入最终评分的轻量候选上限 */
const FINAL_EVAL_CAP = 240;

const clampRange = (min: number, max: number, lo: number, hi: number): { min: number; max: number } => ({
  min: Math.min(hi, Math.max(lo, min)),
  max: Math.min(hi, Math.max(lo, max)),
});

/**
 * 扩增片段引物设计。
 *
 * 与 `designPrimers` 的区别：
 * - 不依赖文档坐标 / 环状拓扑，直接对一段目标序列设计（坐标是序列内部坐标）；
 * - 长度、Tm、GC% 是硬性条件，任一不满足直接淘汰（支持 GC 0–100 的极端设定）；
 * - 同聚物 / GC clamp / 发夹 / 二聚体只作为警示参与评分，不再一票否决。
 */
export function designAmplicon(input: AmpliconDesignInput): AmpliconDesignResult {
  const t0 = nowMs();
  const seq = input.seq.toUpperCase();
  const L = seq.length;
  const p = input.params;
  const tmOpts = input.tmOpts ?? DEFAULT_TM_OPTIONS;
  const maxPairs = Math.max(1, input.maxPairs ?? 20);
  const mode = input.mode;
  const requested = mode === 'full' ? L : Math.max(1, Math.floor(input.productLength ?? L));
  const relaxedHints: RelaxHint[] = [];

  const minLen = Math.max(6, Math.min(p.lenMin, p.lenMax));
  const maxLen = Math.min(80, Math.max(p.lenMin, p.lenMax));

  const empty = (productLength: number, evaluatedPairs: number): AmpliconDesignResult => ({
    pairs: [],
    relaxedHints,
    targetLength: L,
    productLength,
    evaluatedPairs,
    elapsedMs: nowMs() - t0,
  });

  if (L < 2 * minLen + 2) {
    relaxedHints.push({ param: 'region', suggested: { min: 2 * minLen + 2, max: L } });
    return empty(requested, 0);
  }
  if (mode === 'internal' && requested > L) {
    // 产物比目标序列还长：只能把产物长度放到目标长度
    relaxedHints.push({ param: 'product', suggested: { min: L, max: L } });
    return empty(L, 0);
  }

  const productLength = mode === 'full' ? L : requested;
  if (productLength < 2 * minLen + 2) {
    relaxedHints.push({ param: 'product', suggested: { min: 2 * minLen + 2, max: L } });
    return empty(productLength, 0);
  }

  const tmIndex = createTmPrefixIndex(seq, tmOpts);
  const tmCenter = (p.tmMin + p.tmMax) / 2;

  interface Cand {
    start: number;
    end: number;
    sequence: string;
    tm: number;
    gc: number;
    len: number;
    strand: Strand;
  }

  /** 硬性过滤：长度 / Tm / GC% */
  const evaluate = (s: number, e: number, strand: Strand): Cand | null => {
    const len = e - s;
    if (len < minLen || len > maxLen) {
      return null;
    }
    const tm = tmIndex.tmRawOf(s, e);
    if (tm === null || tm < p.tmMin || tm > p.tmMax) {
      return null;
    }
    const gc = (tmIndex.gcCountOf(s, e) / len) * 100;
    if (gc < p.gcMin || gc > p.gcMax) {
      return null;
    }
    const raw = seq.slice(s, e);
    return {
      start: s,
      end: e,
      sequence: strand === 1 ? raw : reverseComplement(raw),
      tm: round1(tm),
      gc: round1(gc),
      len,
      strand,
    };
  };

  const light = (c: Cand): CandidatePrimer => ({
    start: c.start,
    end: c.end,
    sequence: c.sequence,
    tm: c.tm,
    gc: c.gc,
    len: c.len,
    strand: c.strand,
    warnings: [],
  });

  const toPair = (f: Cand, r: Cand, size: number): PrimerPair => {
    const fc = light(f);
    const rc = light(r);
    const warnings: PrimerWarning[] = [
      ...detectPrimerWarnings(fc.sequence),
      ...detectPrimerWarnings(rc.sequence),
    ];
    if (endDimerRun(fc.sequence, rc.sequence) >= 4) {
      warnings.push('endDimer');
    }
    const unique = [...new Set(warnings)];
    return {
      id: `amp-${f.start}-${r.end}-${size}`,
      score: scorePair(fc, rc, unique),
      forward: { ...fc, warnings: unique },
      reverse: { ...rc, warnings: unique },
      productStart: f.start,
      productEnd: r.end,
      productSize: size,
      tmDelta: round1(Math.abs(f.tm - r.tm)),
      warnings: unique,
    };
  };

  /** 每侧按 |Tm − 中点| 排序取前 N 条 */
  const pickBest = (list: Cand[], n: number): Cand[] => {
    if (list.length <= n) {
      return list;
    }
    return [...list]
      .sort((a, b) => Math.abs(a.tm - tmCenter) - Math.abs(b.tm - tmCenter))
      .slice(0, n);
  };

  interface RawPair {
    f: Cand;
    r: Cand;
    size: number;
    pre: number;
  }
  const raws: RawPair[] = [];
  let evaluatedPairs = 0;

  if (mode === 'full') {
    const fwd: Cand[] = [];
    const rev: Cand[] = [];
    for (let len = minLen; len <= maxLen; len += 1) {
      if (len > L - minLen) {
        break;
      }
      const f = evaluate(0, len, 1);
      if (f !== null) {
        fwd.push(f);
      }
      const r = evaluate(L - len, L, -1);
      if (r !== null) {
        rev.push(r);
      }
    }
    for (const f of fwd) {
      for (const r of rev) {
        if (f.end >= r.start) {
          continue;
        }
        evaluatedPairs += 1;
        raws.push({ f, r, size: L, pre: scorePair(light(f), light(r), []) });
      }
    }
  } else {
    const maxStart = L - productLength;
    const step = Math.max(1, Math.ceil((maxStart + 1) / MAX_AMPLICON_WINDOWS));
    const starts: number[] = [];
    for (let s = 0; s <= maxStart; s += step) {
      starts.push(s);
    }
    if (starts[starts.length - 1] !== maxStart) {
      starts.push(maxStart);
    }
    for (const s of starts) {
      const end = s + productLength;
      const fwd: Cand[] = [];
      const rev: Cand[] = [];
      for (let len = minLen; len <= maxLen; len += 1) {
        if (len > productLength - minLen) {
          break;
        }
        const f = evaluate(s, s + len, 1);
        if (f !== null) {
          fwd.push(f);
        }
        const r = evaluate(end - len, end, -1);
        if (r !== null) {
          rev.push(r);
        }
      }
      if (fwd.length === 0 || rev.length === 0) {
        continue;
      }
      for (const f of pickBest(fwd, SIDE_KEEP)) {
        for (const r of pickBest(rev, SIDE_KEEP)) {
          if (f.end >= r.start) {
            continue;
          }
          evaluatedPairs += 1;
          raws.push({
            f,
            r,
            size: productLength,
            pre: scorePair(light(f), light(r), []),
          });
        }
      }
    }
  }

  raws.sort((a, b) => b.pre - a.pre);
  const pairs = raws
    .slice(0, FINAL_EVAL_CAP)
    .map((raw) => toPair(raw.f, raw.r, raw.size))
    .sort((a, b) => b.score - a.score || a.productStart - b.productStart)
    .slice(0, maxPairs);

  if (pairs.length === 0) {
    // 沿用应用原有放宽顺序：Tm → GC → 长度 → 产物
    relaxedHints.push(
      { param: 'tm', suggested: clampRange(p.tmMin - 4, p.tmMax + 4, 0, 120) },
      { param: 'gc', suggested: clampRange(p.gcMin - 10, p.gcMax + 10, 0, 100) },
      { param: 'len', suggested: clampRange(p.lenMin - 3, p.lenMax + 3, 6, 80) },
      {
        param: 'product',
        suggested:
          mode === 'internal'
            ? { min: Math.min(productLength, L), max: Math.max(minLen * 2 + 2, Math.min(L, productLength * 2)) }
            : { min: 2 * minLen + 2, max: L },
      },
    );
  }

  return {
    pairs,
    relaxedHints,
    targetLength: L,
    productLength,
    evaluatedPairs,
    elapsedMs: nowMs() - t0,
  };
}

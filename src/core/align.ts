/**
 * 测序读段比对（纯函数，ARCHITECTURE §5.4）。
 *
 * 为什么不用 Smith-Waterman 全局：手机上 20 kb × 3 kb 的全局 DP 是 6×10⁷ 格，
 * 秒级起步。这里改成「k-mer 种子定位 + 带状 affine Gotoh 精修」：
 *   种子阶段把搜索空间压到一条对角线，精修只在 ±band（64）内做 DP，
 *   计算量从 n×m 降到 m×(2·band+1)。
 *
 * 半全局（glocal）：读段必须全长参与，参考两端 gap 不罚分（测序读段是参考的子串）。
 */
import type { AlignDiff, AlignOp, AlignOpKind, AlignResult, Range, Strand, Topology } from '../types';
import { nowMs } from './format';
import { reverseComplement } from './seq';

/** 序列字母表：核酸按 2 bit 编码并尝试反向互补；蛋白按 20 种氨基酸编码 */
export type AlignAlphabet = 'dna' | 'protein';

export interface AlignOptions {
  alphabet: AlignAlphabet;
  k: number;
  band: number;
  maxSeedHits: number;
  minSeedVotes: number;
  matchScore: number;
  mismatchPenalty: number;
  gapOpen: number;
  gapExtend: number;
  minIdentity: number;
  minAlignedLength: number;
  tryReverseComplement: boolean;
}

export const DEFAULT_ALIGN_OPTIONS: AlignOptions = {
  alphabet: 'dna',
  k: 12,
  band: 64,
  maxSeedHits: 64,
  minSeedVotes: 8,
  matchScore: 2,
  mismatchPenalty: -3,
  gapOpen: -6,
  gapExtend: -1,
  minIdentity: 0.5,
  minAlignedLength: 30,
  tryReverseComplement: true,
};

/** 蛋白模式默认参数：k=4，BLOSUM62 打分，gap 略重 */
const PROTEIN_ALIGN_DEFAULTS: AlignOptions = {
  ...DEFAULT_ALIGN_OPTIONS,
  alphabet: 'protein',
  k: 4,
  gapOpen: -10,
  gapExtend: -1,
  minIdentity: 0.3,
  minAlignedLength: 10,
  tryReverseComplement: false,
};

/** BLOSUM62 顺序（编码下标与打分矩阵共用） */
const PROTEIN_ORDER = 'ARNDCQEGHILKMFPSTWYV';
const PROTEIN_INDEX: Readonly<Record<string, number>> = Object.fromEntries(
  [...PROTEIN_ORDER].map((ch, index) => [ch, index]),
);

/** BLOSUM62 打分矩阵（行优先，顺序同 PROTEIN_ORDER） */
const BLOSUM62 = new Int8Array([
  4, -1, -2, -2, 0, -1, -1, 0, -2, -1, -1, -1, -1, -2, -1, 1, 0, -3, -2, 0,
  -1, 5, 0, -2, -3, 1, 0, -2, 0, -3, -2, 2, -1, -3, -2, -1, -1, -3, -2, -3,
  -2, 0, 6, 1, -3, 0, 0, 0, 1, -3, -3, 0, -2, -3, -2, 1, 0, -4, -2, -3,
  -2, -2, 1, 6, -3, 0, 2, -1, -1, -3, -4, -1, -3, -3, -1, 0, -1, -4, -3, -3,
  0, -3, -3, -3, 9, -3, -4, -3, -3, -1, -1, -3, -1, -2, -3, -1, -1, -2, -2, -1,
  -1, 1, 0, 0, -3, 5, 2, -2, 0, -3, -2, 1, 0, -3, -1, 0, -1, -2, -1, -2,
  -1, 0, 0, 2, -4, 2, 5, -2, 0, -3, -3, 1, -2, -3, -1, 0, -1, -3, -2, -2,
  0, -2, 0, -1, -3, -2, -2, 6, -2, -4, -4, -2, -3, -3, -2, 0, -2, -2, -3, -3,
  -2, 0, 1, -1, -3, 0, 0, -2, 8, -3, -3, -1, -2, -1, -2, -1, -2, -2, 2, -3,
  -1, -3, -3, -3, -1, -3, -3, -4, -3, 4, 2, -3, 1, 0, -3, -2, -1, -3, -1, 3,
  -1, -2, -3, -4, -1, -2, -3, -4, -3, 2, 4, -2, 2, 0, -3, -2, -1, -2, -1, 1,
  -1, 2, 0, -1, -3, 1, 1, -2, -1, -3, -2, 5, -1, -3, -1, 0, -1, -3, -2, -2,
  -1, -1, -2, -3, -1, 0, -2, -3, -2, 1, 2, -1, 5, 0, -2, -1, -1, -1, -1, 1,
  -2, -3, -3, -3, -2, -3, -3, -3, -1, 0, 0, -3, 0, 6, -4, -2, -2, 1, 3, -1,
  -1, -2, -2, -1, -3, -1, -1, -2, -2, -3, -3, -1, -2, -4, 7, -1, -1, -4, -3, -2,
  1, -1, 1, 0, -1, 0, 0, 0, -1, -2, -2, 0, -1, -2, -1, 4, 1, -3, -2, -2,
  0, -1, 0, -1, -1, -1, -1, -2, -2, -1, -1, -1, -1, -2, -1, 1, 5, -2, -2, 0,
  -3, -3, -4, -4, -2, -2, -3, -2, -2, -3, -2, -3, -1, 1, -4, -3, -2, 11, 2, -3,
  -2, -2, -2, -3, -2, -1, -2, -3, 2, -1, -1, -2, -1, 3, -3, -2, -2, 2, 7, -1,
  0, -3, -3, -3, -1, -2, -2, -3, -3, 3, 1, -2, 1, -1, -2, -2, 0, -3, -1, 4,
]);

const NEG = -1_000_000;

/** 序列编码：DNA 用 2 bit，蛋白用 5 bit（20 种氨基酸） */
function encodeSequence(seq: string, alphabet: AlignAlphabet): Int8Array {
  const out = new Int8Array(seq.length);
  if (alphabet === 'dna') {
    for (let i = 0; i < seq.length; i += 1) {
      const code = seq.charCodeAt(i);
      if (code === 65) out[i] = 0;
      else if (code === 67) out[i] = 1;
      else if (code === 71) out[i] = 2;
      else if (code === 84 || code === 85) out[i] = 3;
      else out[i] = -1;
    }
    return out;
  }
  for (let i = 0; i < seq.length; i += 1) {
    out[i] = PROTEIN_INDEX[seq[i]] ?? -1;
  }
  return out;
}

/** 每个字母占用的 bit 数 */
function alphabetBits(alphabet: AlignAlphabet): number {
  return alphabet === 'dna' ? 2 : 5;
}

/** 在 query 上建 k-mer 索引（O(m) 内存；reference 可能 2 Mb，不能建索引） */
function buildQueryIndex(
  query: string,
  k: number,
  maxSeedHits: number,
  alphabet: AlignAlphabet,
): Map<number, number[]> {
  const index = new Map<number, number[]>();
  const bits = alphabetBits(alphabet);
  const code = encodeSequence(query, alphabet);
  const mask = (1 << (bits * k)) - 1;
  let key = 0;
  let valid = 0;
  for (let i = 0; i < code.length; i += 1) {
    const b = code[i];
    if (b < 0) {
      valid = 0;
      key = 0;
      continue;
    }
    key = ((key << bits) | b) & mask;
    valid += 1;
    if (valid < k) {
      continue;
    }
    const pos = i - k + 1;
    const list = index.get(key);
    if (list === undefined) {
      index.set(key, [pos]);
    } else {
      list.push(pos);
    }
  }
  // 低复杂度 k-mer（出现次数过多）直接丢弃，抗重复序列
  for (const [key2, list] of index) {
    if (list.length > maxSeedHits) {
      index.delete(key2);
    }
  }
  return index;
}

/** 扫描参考，按对角线投票。索引 = diagonal + m */
function seedVotes(
  refCode: Int8Array,
  index: Map<number, number[]>,
  k: number,
  m: number,
  alphabet: AlignAlphabet,
): Int32Array {
  const votes = new Int32Array(refCode.length + m + 1);
  const bits = alphabetBits(alphabet);
  const mask = (1 << (bits * k)) - 1;
  let key = 0;
  let valid = 0;
  for (let i = 0; i < refCode.length; i += 1) {
    const b = refCode[i];
    if (b < 0) {
      valid = 0;
      key = 0;
      continue;
    }
    key = ((key << bits) | b) & mask;
    valid += 1;
    if (valid < k) {
      continue;
    }
    const list = index.get(key);
    if (list === undefined) {
      continue;
    }
    const refPos = i - k + 1;
    for (let t = 0; t < list.length; t += 1) {
      votes[refPos - list[t] + m] += 1;
    }
  }
  return votes;
}

interface Cluster {
  /** 对角线（refPos - queryPos） */
  diag: number;
  votes: number;
}

/** 取票数最高的对角簇（±4 合并），可排除一段区间 */
function pickCluster(votes: Int32Array, m: number, excludeLo: number, excludeHi: number): Cluster | null {
  const W = 4;
  let best = 0;
  let bestCenter = -1;
  const n = votes.length;
  for (let d = 0; d < n; d += 1) {
    if (d >= excludeLo && d <= excludeHi) {
      continue;
    }
    let sum = 0;
    const lo = Math.max(0, d - W);
    const hi = Math.min(n - 1, d + W);
    for (let t = lo; t <= hi; t += 1) {
      sum += votes[t];
    }
    if (sum > best) {
      best = sum;
      bestCenter = d;
    }
  }
  if (bestCenter < 0 || best === 0) {
    return null;
  }
  return { diag: bestCenter - m, votes: best };
}

interface RawOp {
  kind: AlignOpKind;
  /** 0-based 读段坐标 */
  qPos: number;
  /** 0-based 参考（refScan）坐标 */
  rPos: number;
}

interface RefineResult {
  ops: RawOp[];
  /** 参考窗口内实际起始列 */
  startCol: number;
  endCol: number;
}

/**
 * 带状 affine Gotoh（半全局）。
 * 分数用滚动行，回溯方向压进 1 byte/cell（2bit × 3 矩阵），内存 ≈ 867 KB @ 3 kb 读段。
 */
function bandedGotoh(
  refWin: string,
  query: string,
  opts: AlignOptions,
): RefineResult | null {
  const m = query.length;
  const bw = refWin.length;
  if (m === 0 || bw === 0) {
    return null;
  }
  const cols = bw + 1;
  const tb = new Uint8Array((m + 1) * cols);
  const qCodes = encodeSequence(query, opts.alphabet);
  const refCodes = encodeSequence(refWin, opts.alphabet);

  /**
   * 读段里的非字母表字符不允许作为「插入」参与比对。
   * 否则连续 20 个 N 会被算成「删除 20 bp 参考 + 插入 20 bp N」——
   * 分数上比 20 个 mismatch 便宜，但会把测序噪声伪装成 indel（§5.4 必测用例 6）。
   * 蛋白模式下所有标准氨基酸都可作为插入。
   */
  const gappable = new Uint8Array(m);
  for (let i = 0; i < m; i += 1) {
    gappable[i] = qCodes[i] >= 0 ? 1 : 0;
  }

  let prevM = new Int32Array(cols);
  let prevIx = new Int32Array(cols);
  let prevIy = new Int32Array(cols);
  let curM = new Int32Array(cols);
  let curIx = new Int32Array(cols);
  let curIy = new Int32Array(cols);

  prevIx.fill(NEG);
  prevIy.fill(NEG);
  // 参考前缀自由（glocal）：第 0 行全 0
  for (let j = 0; j < cols; j += 1) {
    prevM[j] = 0;
  }

  for (let i = 1; i <= m; i += 1) {
    curM.fill(NEG);
    curIx.fill(NEG);
    curIy.fill(NEG);
    const rowBase = i * cols;
    // 第 0 列：读段前 i 个碱基全部是「相对参考的插入」
    const rowGappable = gappable[i - 1] === 1;
    curIx[0] = rowGappable ? opts.gapOpen + (i - 1) * opts.gapExtend : NEG;
    const qChar = query.charCodeAt(i - 1);
    const qCode = qCodes[i - 1];
    for (let j = 1; j <= bw; j += 1) {
      const dm = prevM[j - 1];
      const dx = prevIx[j - 1];
      const dy = prevIy[j - 1];
      let src = 0;
      let bestPrev = dm;
      if (dx > bestPrev) {
        bestPrev = dx;
        src = 1;
      }
      if (dy > bestPrev) {
        bestPrev = dy;
        src = 2;
      }
      const isMatch = qChar === refWin.charCodeAt(j - 1);
      let substitution: number;
      if (opts.alphabet === 'protein') {
        const rCode = refCodes[j - 1];
        substitution =
          qCode >= 0 && rCode >= 0 ? BLOSUM62[qCode * 20 + rCode] : opts.mismatchPenalty;
      } else {
        substitution = isMatch ? opts.matchScore : opts.mismatchPenalty;
      }
      curM[j] = bestPrev <= NEG / 2 ? NEG : bestPrev + substitution;

      // Ix：消费 query（读段插入）
      let ixSrc = 0;
      if (rowGappable) {
        const ixOpen = prevM[j] + opts.gapOpen;
        const ixExt = prevIx[j] + opts.gapExtend;
        let ixBest = ixOpen;
        if (ixExt > ixBest) {
          ixBest = ixExt;
          ixSrc = 1;
        }
        curIx[j] = ixBest;
      } else {
        curIx[j] = NEG;
      }

      // Iy：消费 ref（读段缺失）
      const iyOpen = curM[j - 1] + opts.gapOpen;
      const iyExt = curIy[j - 1] + opts.gapExtend;
      let iySrc = 0;
      let iyBest = iyOpen;
      if (iyExt > iyBest) {
        iyBest = iyExt;
        iySrc = 1;
      }
      curIy[j] = iyBest;

      tb[rowBase + j] = (src & 3) | ((ixSrc & 3) << 2) | ((iySrc & 3) << 4);
    }
    const tmpM = prevM;
    const tmpIx = prevIx;
    const tmpIy = prevIy;
    prevM = curM;
    prevIx = curIx;
    prevIy = curIy;
    curM = tmpM;
    curIx = tmpIx;
    curIy = tmpIy;
  }

  // 终点：query 末行任意列取最大（参考尾部自由）
  let bestScore = NEG;
  let bestJ = 0;
  let state = 0;
  for (let j = 0; j <= bw; j += 1) {
    if (prevM[j] > bestScore) {
      bestScore = prevM[j];
      bestJ = j;
      state = 0;
    }
    if (prevIx[j] > bestScore) {
      bestScore = prevIx[j];
      bestJ = j;
      state = 1;
    }
    if (prevIy[j] > bestScore) {
      bestScore = prevIy[j];
      bestJ = j;
      state = 2;
    }
  }
  if (bestScore <= NEG / 2 || bestJ <= 0) {
    return null;
  }

  // 回溯
  const opsRev: RawOp[] = [];
  let i = m;
  let j = bestJ;
  while (i > 0) {
    const byte = tb[i * cols + j];
    if (state === 0) {
      if (j <= 0) {
        return null;
      }
      const isMatch = query.charCodeAt(i - 1) === refWin.charCodeAt(j - 1);
      opsRev.push({ kind: isMatch ? 'M' : 'X', qPos: i - 1, rPos: j - 1 });
      const src = byte & 3;
      i -= 1;
      j -= 1;
      state = src === 0 ? 0 : src === 1 ? 1 : 2;
    } else if (state === 1) {
      opsRev.push({ kind: 'I', qPos: i - 1, rPos: j });
      const src = (byte >> 2) & 3;
      i -= 1;
      state = src === 0 ? 0 : 1;
    } else {
      if (j <= 0) {
        return null;
      }
      opsRev.push({ kind: 'D', qPos: i, rPos: j - 1 });
      const src = (byte >> 4) & 3;
      j -= 1;
      state = src === 0 ? 0 : 2;
    }
  }

  opsRev.reverse();
  return { ops: opsRev, startCol: j, endCol: bestJ };
}

/** 游程合并 CIGAR */
function buildCigar(ops: readonly RawOp[]): AlignOp[] {
  const out: AlignOp[] = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (last !== undefined && last.kind === op.kind) {
      last.length += 1;
    } else {
      out.push({ kind: op.kind, length: 1 });
    }
  }
  return out;
}

/**
 * 把逐碱基操作归并为差异条目（连续同类差异合并为一条）。
 * `refOffset` 是参考窗口在 refScan 中的起始列（op.rPos 是窗口内相对坐标）。
 * `strand === -1` 时把 queryPos 与 queryBase 还原到原始读段方向。
 */
function buildDiffs(
  ops: readonly RawOp[],
  refLen: number,
  queryLen: number,
  strand: Strand,
  refOffset: number,
): AlignDiff[] {
  const diffs: AlignDiff[] = [];
  for (const op of ops) {
    if (op.kind === 'M') {
      continue;
    }
    const kind: AlignDiff['kind'] =
      op.kind === 'X' ? 'mismatch' : op.kind === 'I' ? 'insertion' : 'deletion';
    const refPosRaw = refOffset + op.rPos;
    const refPos = refLen > 0 ? ((refPosRaw % refLen) + refLen) % refLen : 0;
    let queryPos = op.qPos;
    if (strand === -1) {
      queryPos = queryLen - 1 - op.qPos;
    }
    const prev = diffs[diffs.length - 1];
    const contiguous =
      prev !== undefined &&
      prev.kind === kind &&
      // 同一 refPos 上的缺口碱基视为连续（插入）；缺失/错配按 refPos 递增判定
      (kind === 'insertion' ? prev.refPos === refPos : prev.refPos + prev.length === refPos);
    if (contiguous) {
      prev.length += 1;
      if (strand === -1) {
        prev.queryPos = Math.min(prev.queryPos, queryPos);
      }
    } else {
      diffs.push({
        kind,
        refPos,
        queryPos,
        refBase: '',
        queryBase: '',
        length: 1,
      });
    }
  }
  return diffs;
}

/**
 * 统计读段首/尾连续的目标碱基数量（软剪切用）。
 * @param fromStart true = 从头部数，false = 从尾部数
 */
function countEdgeBases(seq: string, base: string, fromStart: boolean): number {
  let count = 0;
  if (fromStart) {
    while (count < seq.length && seq[count] === base) {
      count += 1;
    }
  } else {
    while (count < seq.length && seq[seq.length - 1 - count] === base) {
      count += 1;
    }
  }
  // 整条都是该碱基时不做「全剪切」（交给 m < k 判空）
  return count === seq.length ? 0 : count;
}

/** 完全匹配时的定位结果 */
interface ExactHit {
  /** 参考上的 0-based 起点（环状可能 ≥ 参考长度） */
  start0: number;
  strand: Strand;
}

/** 在参考（环状已补尾）里找整条读段；找不到返回 null */
function findExactHit(
  refScan: string,
  refLength: number,
  query: string,
  alphabet: AlignAlphabet,
  allowReverse: boolean,
): ExactHit | null {
  if (query.length > refScan.length) {
    return null;
  }
  const at = refScan.indexOf(query);
  if (at >= 0) {
    return { start0: at, strand: 1 };
  }
  if (alphabet === 'dna' && allowReverse) {
    const rc = reverseComplement(query);
    if (rc !== query) {
      const rcAt = refScan.indexOf(rc);
      if (rcAt >= 0) {
        return { start0: rcAt, strand: -1 };
      }
    }
  }
  return null;
}

/** 100% 匹配时的结果（无 diffs，单个 M 操作） */
function exactResult(
  refLength: number,
  start0: number,
  length: number,
  strand: Strand,
  clippedStart: number,
  clippedEnd: number,
  t0: number,
): AlignResult {
  const start = start0;
  const endRaw = start0 + length;
  return {
    strand,
    refRange: { start, end: endRaw },
    queryRange: { start: 0, end: length },
    identity: 100,
    matchCount: length,
    mismatchCount: 0,
    insertionCount: 0,
    deletionCount: 0,
    alignedLength: length,
    cigar: [{ kind: 'M', length }],
    diffs: [],
    diagonal: start0,
    seedVotes: 0,
    elapsedMs: nowMs() - t0,
    clippedStart,
    clippedEnd,
  };
}

/**
 * 一条读段 vs 参考。找不到满足阈值的最佳匹配区段时返回 null（UI 显示「未找到匹配区段」）。
 */
export function alignPair(
  reference: string,
  queryRaw: string,
  topo: Topology,
  optsPartial: Partial<AlignOptions> = {},
): AlignResult | null {
  const t0 = nowMs();
  const alphabet = optsPartial.alphabet ?? 'dna';
  const opts: AlignOptions = {
    ...(alphabet === 'protein' ? PROTEIN_ALIGN_DEFAULTS : DEFAULT_ALIGN_OPTIONS),
    ...optsPartial,
    alphabet,
  };
  const ref = reference.toUpperCase();
  const queryFull = queryRaw.toUpperCase();
  const n = ref.length;
  /** 蛋白没有环状拓扑，也没有反向互补 */
  const effectiveTopo: Topology = alphabet === 'protein' ? 'linear' : topo;

  /**
   * 软剪切：测序读段首尾常有几十个 N（低质量区）。它们既不该参与种子投票，
   * 也不该计入 identity 的分母 —— 否则头部长一点就会整段定位失败（QA-08）。
   * 中段的 N 仍然照常按错配计入。
   */
  // 蛋白里的 N 是天冬酰胺，不能当低质量屏蔽
  const clippedStart = alphabet === 'dna' ? countEdgeBases(queryFull, 'N', true) : 0;
  const clippedEnd = alphabet === 'dna' ? countEdgeBases(queryFull, 'N', false) : 0;
  const coreEnd = Math.max(clippedStart, queryFull.length - clippedEnd);
  const query0 = queryFull.slice(clippedStart, coreEnd);
  const m = query0.length;
  if (n < opts.k || m < opts.k) {
    return null;
  }

  /**
   * 快速通道：整条读段（或整条序列）完整落在参考里时直接给 100%，
   * 跳过种子与 DP。10 kb 级别的 consensus 与参考相同时，DP 在手机上要十几秒，
   * 这一步能把它降到毫秒级；有差异时仍走完整算法。
   */
  // 环状参考补尾巴，否则跨原点读段会被判「无匹配」
  const padLen = effectiveTopo === 'circular' ? Math.min(m + opts.k, n) : 0;
  const refScan = padLen > 0 ? ref + ref.slice(0, padLen) : ref;

  if (m >= opts.k) {
    // 快速通道只处理「足够长、无软剪切」的整条匹配；短读段仍交给完整算法做阈值判定
    const minAligned = Math.max(opts.k * 2, opts.minAlignedLength);
    if (clippedStart === 0 && clippedEnd === 0 && m >= minAligned) {
      const hit = findExactHit(refScan, n, query0, alphabet, opts.tryReverseComplement);
      if (hit !== null) {
        return exactResult(n, hit.start0, m, hit.strand, clippedStart, clippedEnd, t0);
      }
    }
  }

  const refCode = encodeSequence(refScan, alphabet);
  const minIdPct = opts.minIdentity <= 1 ? opts.minIdentity * 100 : opts.minIdentity;

  const orientations: Strand[] =
    alphabet === 'dna' && opts.tryReverseComplement ? [1, -1] : [1];
  /**
   * 正反两个方向都要算完再选最优。
   * 之前是「先正向，通过阈值就直接返回」：T7 terminator 这类反向读段
   * 偶尔能在正向凑出 50% 出头的假比对，于是永远轮不到反向互补，
   * 表现为一致度只有 50% 多。这里改为比较两条链的匹配碱基数。
   */
  let best: AlignResult | null = null;
  let bestMatches = -1;
  let bestIdentity = -1;

  for (const strand of orientations) {
    const query = strand === 1 ? query0 : reverseComplement(query0);
    const index = buildQueryIndex(query, opts.k, opts.maxSeedHits, alphabet);
    if (index.size === 0) {
      continue;
    }
    const votes = seedVotes(refCode, index, opts.k, m, alphabet);
    const first = pickCluster(votes, m, -1, -1);
    if (first === null || first.votes < opts.minSeedVotes) {
      continue;
    }
    const second = pickCluster(
      votes,
      m,
      first.diag + m - opts.band,
      first.diag + m + opts.band,
    );

    const candidates: Cluster[] = [first];
    if (second !== null && second.votes >= opts.minSeedVotes) {
      candidates.push(second);
    }

    for (const cluster of candidates) {
      const refStart = Math.max(0, cluster.diag - opts.band);
      const refEnd = Math.min(refScan.length, cluster.diag + m + opts.band);
      if (refEnd - refStart < Math.min(m, 8)) {
        continue;
      }
      const refined = bandedGotoh(refScan.slice(refStart, refEnd), query, opts);
      if (refined === null) {
        continue;
      }

      let matchCount = 0;
      let mismatchCount = 0;
      let insertionCount = 0;
      let deletionCount = 0;
      for (const op of refined.ops) {
        if (op.kind === 'M') {
          matchCount += 1;
        } else if (op.kind === 'X') {
          mismatchCount += 1;
        } else if (op.kind === 'I') {
          insertionCount += 1;
        } else {
          deletionCount += 1;
        }
      }
      const alignedLength = refined.ops.length;
      if (alignedLength < opts.minAlignedLength) {
        continue;
      }
      const identity = (matchCount / alignedLength) * 100;
      if (identity < minIdPct) {
        continue;
      }

      const refRangeStart = refStart + refined.startCol;
      const refRangeEnd = refStart + refined.endCol;
      let refRange: Range = { start: refRangeStart, end: refRangeEnd };
      if (effectiveTopo === 'linear') {
        refRange = {
          start: Math.min(refRangeStart, n),
          end: Math.min(refRangeEnd, n),
        };
      } else if (refRangeEnd - refRangeStart > n) {
        refRange = { start: refRangeStart, end: refRangeStart + n };
      }

      const diffs = buildDiffs(refined.ops, n, m, strand, refStart);
      // 软剪切的头部要让 diffs 的 queryPos 回到原始读段坐标
      if (clippedStart > 0) {
        for (const d of diffs) {
          d.queryPos += clippedStart;
        }
      }

      // 逐碱基回填 refBase / queryBase（与 diffs 的合并顺序严格一致）
      let diffIdx = 0;
      let runPos = 0;
      for (const op of refined.ops) {
        if (op.kind === 'M') {
          continue;
        }
        const kind: AlignDiff['kind'] =
          op.kind === 'X' ? 'mismatch' : op.kind === 'I' ? 'insertion' : 'deletion';
        const target = diffs[diffIdx];
        if (target === undefined || target.kind !== kind) {
          continue;
        }
        // op.rPos 是「窗口内相对列」，回填真实碱基必须加上 refStart
        const absRPos = refStart + op.rPos;
        const refBase = absRPos >= 0 && absRPos < refScan.length ? refScan[absRPos] : '';
        const queryBase = op.qPos >= 0 && op.qPos < query.length ? query[op.qPos] : '';
        if (kind !== 'deletion') {
          target.queryBase += queryBase;
        }
        if (kind !== 'insertion') {
          target.refBase += refBase;
        }
        runPos += 1;
        if (runPos >= target.length) {
          runPos = 0;
          diffIdx += 1;
        }
      }

      // 反向互补读段：把差异里记录的读段碱基还原成原始读段方向
      if (strand === -1) {
        for (const d of diffs) {
          if (d.queryBase.length > 0) {
            d.queryBase = reverseComplement(d.queryBase);
          }
        }
      }

      const better =
        matchCount > bestMatches || (matchCount === bestMatches && identity > bestIdentity);
      if (!better) {
        continue;
      }

      best = {
        strand,
        refRange,
        queryRange: { start: clippedStart, end: clippedStart + m },
        identity: Math.round(identity * 10) / 10,
        matchCount,
        mismatchCount,
        insertionCount,
        deletionCount,
        alignedLength,
        cigar: buildCigar(refined.ops),
        diffs,
        diagonal: cluster.diag,
        seedVotes: cluster.votes,
        elapsedMs: 0,
        clippedStart,
        clippedEnd,
      };
      bestMatches = matchCount;
      bestIdentity = identity;
    }
  }

  if (best !== null) {
    best.elapsedMs = Math.round((nowMs() - t0) * 10) / 10;
  }
  return best;
}

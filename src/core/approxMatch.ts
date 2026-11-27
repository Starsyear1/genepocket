/**
 * 近似匹配（允许错配 / 少选 / 多选）。
 *
 * 采用 Sellers 算法：模式串与文本任意子串做编辑距离（自由起点、自由终点），
 * 替换 / 缺失 / 多出各计 1。
 *
 * 术语（相对「查询」而言）：
 * - mismatch：查询与序列同一位置碱基不同（替换）；
 * - extra   ：查询里有、序列里没有的碱基（多选 → 序列缺这几位）；
 * - missing ：序列里有、查询里没有的碱基（少选 → 查询缺这几位）。
 */
import { reverseComplement } from './seq';

export interface ApproxHit {
  /** 0-based 命中起点 */
  start: number;
  /** 命中覆盖的文本长度 */
  length: number;
  /** 编辑距离（错配总数） */
  distance: number;
  /** 不匹配位置的绝对坐标（替换位点） */
  mismatches: number[];
  /** 序列有、查询没有的碱基数 */
  missing: number;
  /** 查询有、序列没有的碱基数 */
  extra: number;
  /** 第一个插入 / 缺失位点（0-based 文本坐标），无则为 null */
  indelAt: number | null;
}

const DIR_DIAG = 0;
const DIR_UP = 1;
const DIR_LEFT = 2;

interface Alignment {
  start: number;
  length: number;
  mismatches: number[];
  missing: number;
  extra: number;
  indelAt: number | null;
}

/**
 * 跑一遍 Sellers DP，返回最后一行（每个文本终点的最小编辑距离）。
 * `trace` 可选：传入时写入回溯方向，供回溯取坐标。
 */
function sellersLastRow(
  text: string,
  pattern: string,
  trace: Uint8Array | null,
): Uint16Array {
  const m = pattern.length;
  const n = text.length;
  const stride = n + 1;
  let prev = new Uint16Array(stride);
  let cur = new Uint16Array(stride);
  for (let i = 1; i <= m; i += 1) {
    cur[0] = i;
    const pc = pattern[i - 1];
    for (let j = 1; j <= n; j += 1) {
      const diag = prev[j - 1] + (pc === text[j - 1] ? 0 : 1);
      const up = prev[j] + 1;
      const left = cur[j - 1] + 1;
      let best = diag;
      let dir = DIR_DIAG;
      if (up < best) {
        best = up;
        dir = DIR_UP;
      }
      if (left < best) {
        best = left;
        dir = DIR_LEFT;
      }
      cur[j] = best;
      if (trace !== null) {
        trace[i * stride + j] = dir;
      }
    }
    const swap = prev;
    prev = cur;
    cur = swap;
  }
  return prev;
}

/** 从 (m, endJ) 回溯，得到对齐区间与差异明细 */
function traceback(
  text: string,
  pattern: string,
  trace: Uint8Array,
  endJ: number,
): Alignment {
  const m = pattern.length;
  const stride = text.length + 1;
  let i = m;
  let j = endJ;
  const mismatches: number[] = [];
  let missing = 0;
  let extra = 0;
  let indelAt: number | null = null;
  while (i > 0) {
    const dir = j === 0 ? DIR_UP : trace[i * stride + j];
    if (dir === DIR_DIAG) {
      if (pattern[i - 1] !== text[j - 1]) {
        mismatches.push(j - 1);
      }
      i -= 1;
      j -= 1;
    } else if (dir === DIR_UP) {
      // 查询多出一个碱基（序列里没有）
      extra += 1;
      if (indelAt === null) {
        indelAt = j;
      }
      i -= 1;
    } else {
      // 序列多出一个碱基（查询少选）
      missing += 1;
      if (indelAt === null) {
        indelAt = j - 1;
      }
      j -= 1;
    }
  }
  mismatches.sort((a, b) => a - b);
  return { start: j, length: endJ - j, mismatches, missing, extra, indelAt };
}

/** 两处近似命中取更优（距离优先，其次长度更接近模式串） */
function pickBetter(a: ApproxHit | null, b: ApproxHit | null, patternLength: number): ApproxHit | null {
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  if (b.distance !== a.distance) {
    return b.distance < a.distance ? b : a;
  }
  return Math.abs(b.length - patternLength) < Math.abs(a.length - patternLength) ? b : a;
}

/**
 * 找出文本中所有编辑距离 ≤ maxDistance 的近似命中。
 * 结果按起点升序、互相不重叠（同簇保留距离最小的）。
 */
export function findApproxAll(
  text: string,
  pattern: string,
  maxDistance: number,
  limit = 200,
): ApproxHit[] {
  // 序列可能保留导入原文的小写，近似匹配统一按大写比较
  text = text.toUpperCase();
  pattern = pattern.toUpperCase();
  const m = pattern.length;
  const n = text.length;
  if (m === 0 || n === 0 || maxDistance < 0) {
    return [];
  }
  const trace = new Uint8Array((m + 1) * (n + 1));
  const last = sellersLastRow(text, pattern, trace);
  const candidates: ApproxHit[] = [];
  for (let j = 0; j <= n; j += 1) {
    if (last[j] > maxDistance) {
      continue;
    }
    const align = traceback(text, pattern, trace, j);
    if (align.length <= 0 || align.length < m - maxDistance) {
      continue;
    }
    candidates.push({ ...align, distance: last[j] });
  }
  candidates.sort(
    (a, b) =>
      a.start - b.start ||
      a.distance - b.distance ||
      Math.abs(a.length - m) - Math.abs(b.length - m),
  );
  const kept: ApproxHit[] = [];
  for (const hit of candidates) {
    const prev = kept[kept.length - 1];
    if (prev !== undefined && hit.start < prev.start + Math.max(1, prev.length)) {
      // 同一簇：优先距离更小；距离相同优先长度更接近查询（避免把末端缺一碱基当成命中）
      if (
        hit.distance < prev.distance ||
        (hit.distance === prev.distance &&
          Math.abs(hit.length - m) < Math.abs(prev.length - m))
      ) {
        kept[kept.length - 1] = hit;
      }
      continue;
    }
    kept.push(hit);
    if (kept.length >= limit) {
      break;
    }
  }
  return kept;
}

/**
 * 全文本最相似的一处（编辑距离最小；同距离优先长度接近模式串的）。
 */
export function findBestApprox(text: string, pattern: string): ApproxHit | null {
  text = text.toUpperCase();
  pattern = pattern.toUpperCase();
  const m = pattern.length;
  const n = text.length;
  if (m === 0 || n === 0) {
    return null;
  }
  const trace = new Uint8Array((m + 1) * (n + 1));
  const last = sellersLastRow(text, pattern, trace);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let j = 0; j <= n; j += 1) {
    if (last[j] < bestDistance) {
      bestDistance = last[j];
    }
  }
  let chosen: ApproxHit | null = null;
  let tried = 0;
  for (let j = 1; j <= n && tried < 64; j += 1) {
    if (last[j] !== bestDistance) {
      continue;
    }
    tried += 1;
    const align = traceback(text, pattern, trace, j);
    if (align.length <= 0) {
      continue;
    }
    if (chosen === null || Math.abs(align.length - m) < Math.abs(chosen.length - m)) {
      chosen = { ...align, distance: bestDistance };
    }
  }
  return chosen;
}

/** 引物在模板上的最小错配（正 / 反两个方向取更优） */
export interface PrimerMismatch extends ApproxHit {
  /** 命中的模板链：1 = 与正链同向，-1 = 与正链反向 */
  strand: 1 | -1;
}

export function minPrimerMismatch(
  template: string,
  primer: string,
  exclude?: { start: number; end: number },
): PrimerMismatch | null {
  const seq = primer.toUpperCase();
  if (seq.length === 0 || template.length === 0) {
    return null;
  }
  // 把自身结合位点所在的区段剔除，避免「最小错配」永远是自己
  const segments: Array<{ text: string; offset: number }> = [];
  if (exclude === undefined) {
    segments.push({ text: template, offset: 0 });
  } else {
    const end = Math.min(template.length, Math.max(exclude.end, exclude.start));
    const start = Math.min(template.length, Math.max(0, exclude.start));
    if (start > 0) {
      segments.push({ text: template.slice(0, start), offset: 0 });
    }
    segments.push({ text: template.slice(end), offset: end });
  }

  const bestOf = (pattern: string): ApproxHit | null => {
    let best: ApproxHit | null = null;
    for (const segment of segments) {
      const hit = findBestApprox(segment.text, pattern);
      if (hit === null) {
        continue;
      }
      const shifted =
        segment.offset === 0
          ? hit
          : {
              ...hit,
              start: hit.start + segment.offset,
              mismatches: hit.mismatches.map((p) => p + segment.offset),
              indelAt: hit.indelAt === null ? null : hit.indelAt + segment.offset,
            };
      best = pickBetter(best, shifted, pattern.length);
    }
    return best;
  };

  const forward = bestOf(seq);
  const rc = reverseComplement(seq);
  const reverse = rc === seq ? null : bestOf(rc);
  const toMismatch = (hit: ApproxHit | null, strand: 1 | -1): PrimerMismatch | null =>
    hit === null ? null : { ...hit, strand };
  return pickBetter(toMismatch(forward, 1), toMismatch(reverse, -1), seq.length) as PrimerMismatch | null;
}

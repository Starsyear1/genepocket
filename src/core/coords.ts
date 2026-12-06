/**
 * 坐标系：内部唯一表示是 0-based 半开区间 [start, end)（ARCHITECTURE §4）。
 *
 * 为什么环状跨原点用「end 超过 length」而不是「start > end」：
 *   ① 只有一条不变量 start < end，比较/排序/二分/命中测试都不需要 case 分支；
 *   ② 编辑位移时坐标整体加减即可，不会出现「插入后特征突然跳到另一处」；
 *   ③ 虚拟列表渲染时 [start, min(end, scrollEnd)] + [max(start, scrollStart), end]
 *      天然拆成两段。
 *
 * 本文件是纯函数，禁止 import React / DOM / store / Capacitor。
 */
import type { Range, Strand, Topology } from '../types';

/** 环状下标取模（负数也正确） */
export function wrapIndex(i: number, len: number): number {
  if (len <= 0) {
    return 0;
  }
  const m = i % len;
  return m < 0 ? m + len : m;
}

function clampInt(v: number, min: number, max: number): number {
  const n = Math.round(v);
  if (Number.isNaN(n)) {
    return min;
  }
  return Math.min(Math.max(n, min), max);
}

/**
 * 任意输入 → 规范 Range。
 * - linear  : start > end 时自动交换，start === end 时返回空区间；
 * - circular: start > end 视为跨原点（长度 = len - start + end），
 *             长度上限被夹到 len，start 取模到 [0, len)。
 */
export function normalizeRange(start: number, end: number, len: number, topo: Topology): Range {
  if (len <= 0) {
    return { start: 0, end: 0 };
  }
  if (topo === 'linear') {
    let s = clampInt(start, 0, len);
    let e = clampInt(end, 0, len);
    if (s > e) {
      const t = s;
      s = e;
      e = t;
    }
    return { start: s, end: e };
  }
  // circular
  const s = wrapIndex(Math.round(start), len);
  const rawEnd = Number.isNaN(end) ? s : Math.round(end);
  let d = rawEnd - Math.round(start);
  if (d === 0) {
    // start === end：无生物学意义的「整圈」输入不在这里推断，按空区间处理
    return { start: s, end: s };
  }
  if (d < 0) {
    d += len;
  }
  if (d > len) {
    d = len;
  }
  return { start: s, end: s + d };
}

/** `normalizeRange` 的短别名（架构文档 §4.4 使用该名字） */
export const normRange = normalizeRange;

/** 环状语义下的真实长度；接受未规范化的输入 */
export function rangeLength(r: Range, len: number, topo: Topology): number {
  if (topo === 'linear') {
    return Math.max(0, Math.min(r.end, len) - Math.max(r.start, 0));
  }
  if (r.end >= r.start) {
    const d = r.end - r.start;
    return Math.min(d, len);
  }
  return Math.min(len, len - r.start + r.end);
}

/** 是否跨原点（end 超过 length） */
export function wrapsOrigin(r: Range, len: number): boolean {
  return len > 0 && r.end > len;
}

/**
 * 拆成 1~2 段（理论上还可更多，循环兜底），全部落在 [0, len)：
 * `{4600, 4852}` (len 4732) → `[{4600, 4732}, {0, 120}]`
 */
export function splitRange(r: Range, len: number): Range[] {
  if (len <= 0) {
    return [];
  }
  const rawStart = Math.max(0, Math.round(r.start));
  const rawEnd = Math.max(0, Math.round(r.end));
  // 跨度超过一圈的非法输入夹到一圈（与 rangeLength 保持一致），
  // 且起点必须落在 [0, len)，否则渲染层按下标取碱基会拿到 undefined。
  const span = Math.min(len, rawEnd - rawStart);
  if (span <= 0) {
    return [];
  }
  const start = rawStart % len;
  const firstEnd = Math.min(len, start + span);
  const out: Range[] = [{ start, end: firstEnd }];
  let cursor = 0;
  let remaining = span - (firstEnd - start);
  while (remaining > 0) {
    const piece = Math.min(remaining, len);
    out.push({ start: cursor, end: cursor + piece });
    cursor += piece;
    remaining -= piece;
  }
  return out;
}

/** 取子串（自动处理环状跨原点） */
export function sliceRange(seq: string, r: Range, topo: Topology): string {
  const len = seq.length;
  if (len === 0) {
    return '';
  }
  const start = Math.max(0, Math.round(r.start));
  const end = Math.max(0, Math.round(r.end));
  if (end <= start) {
    return '';
  }
  if (topo === 'linear' || end <= len) {
    return seq.slice(start, Math.min(end, len));
  }
  const parts = splitRange({ start, end }, len);
  let out = '';
  for (const p of parts) {
    out += seq.slice(p.start, p.end);
  }
  return out;
}

/** 0-based → 1-based 显示值（自动取模，供 format.ts 使用） */
export function toDisplayBase(i0: number, len: number): number {
  return wrapIndex(Math.round(i0), Math.max(1, len)) + 1;
}

/** 1-based 用户输入 → 0-based（越界夹取到 [0, len-1]） */
export function fromDisplayBase(i1: number, len: number): number {
  if (len <= 0) {
    return 0;
  }
  return clampInt(i1 - 1, 0, len - 1);
}

/**
 * 编辑联动：序列在 `at` 处删除 `delCount` 个碱基并插入 `insLen` 个碱基后，
 * 一个旧区间变成什么。返回 null = 该区间被完全删除。
 *
 * 判定表（ARCHITECTURE §5.7）：
 *   完全在 at 左侧        → 不动
 *   完全在 at 右侧        → 整体平移 Δ = insLen − delCount
 *   跨越 at               → start 夹到 at（若落在删除区内），end 平移 Δ
 *   结果 end <= start      → 视为完全删除
 *
 * 环状跨原点区间同一公式成立（因为 end 允许 > len，不需要取模）。
 */
export function shiftFeatureAfterEdit(
  r: Range,
  at: number,
  delCount: number,
  insLen: number,
  len: number,
  topo: Topology,
): Range | null {
  void topo; // 公式本身与拓扑无关，保留参数以统一调用签名
  const delta = insLen - delCount;
  const editStart = Math.round(at);
  const editEnd = editStart + Math.max(0, delCount);

  if (r.end <= editStart) {
    return { start: r.start, end: r.end };
  }
  if (r.start >= editEnd) {
    return { start: r.start + delta, end: r.end + delta };
  }

  let start = r.start;
  let end = r.end;
  if (start > editStart) {
    start = editStart;
  }
  if (end > editEnd) {
    end += delta;
  } else {
    end = editStart;
  }
  if (end <= start) {
    return null;
  }
  // 环状区间长度不允许绕两圈以上
  if (topo === 'circular' && len > 0 && end - start > len) {
    end = start + len;
  }
  return { start, end };
}

/**
 * 环状「跨原点编辑」后的区间映射。
 *
 * 删除/替换区间跨过 0 点时，`spliceSequence` 会把序列重排成「从删除终点起算」
 * （等价于把原点整体前移 `originShift = at + delCount - len`）。
 * 此时特征/引物坐标若只按 Δ 平移，会与序列整体错位 originShift 个碱基（QA-10）。
 *
 * 本函数把旧区间映射到新坐标系：先减去被删除的弧，再减去原点偏移；
 * 剩余片段若在新环的首尾相接处被分开，会合并成一个 `end > len` 的跨原点区间。
 *
 * @returns null = 区间被完全删除
 */
export function mapRangeAcrossOriginEdit(
  r: Range,
  at: number,
  delCount: number,
  insLen: number,
  len: number,
): Range | null {
  if (len <= 0) {
    return null;
  }
  const del = Math.max(0, Math.min(delCount, len));
  if (del === 0) {
    return shiftFeatureAfterEdit(r, at, 0, insLen, len, 'circular');
  }
  const arcEnd = at + del;
  const keptLen = len - del;
  if (keptLen <= 0) {
    return null;
  }
  const span = Math.max(0, Math.min(len, r.end - r.start));
  if (span <= 0) {
    return null;
  }

  // 保留弧 = [arcEnd, at + len)；旧区间连同 ±len 两个副本各求一次交集
  const pieces: Range[] = [];
  for (const shift of [-len, 0, len]) {
    const from = Math.max(r.start + shift, arcEnd);
    const to = Math.min(r.start + shift + span, at + len);
    if (to > from) {
      pieces.push({ start: from - arcEnd, end: to - arcEnd });
    }
  }
  if (pieces.length === 0) {
    return null;
  }

  pieces.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const piece of pieces) {
    const last = merged[merged.length - 1];
    if (last !== undefined && piece.start <= last.end) {
      last.end = Math.max(last.end, piece.end);
      continue;
    }
    merged.push({ ...piece });
  }
  if (merged.length === 1) {
    return merged[0];
  }
  const first = merged[0];
  const tail = merged[merged.length - 1];
  // 新环的首尾在视觉上相连：末尾片段 + 开头片段合并成跨原点区间（end > len）
  if (first.start === 0 && tail.end === keptLen) {
    return { start: tail.start, end: tail.end + first.end };
  }
  // 真实间隙：P0 按 §4.3 的简化，合并成外壳
  return { start: merged[0].start, end: merged[merged.length - 1].end };
}

interface ParsedLocation {
  range: Range;
  strand: Strand;
  /** join/order 的原始分段（未规范化，0-based） */
  segments?: Range[];
}

interface Interval0 {
  start: number;
  end: number;
}

/** 去掉 `<` `>`（不精确边界）与空白 */
function cleanLocationText(loc: string): string {
  return loc.replace(/[\s<>]/g, '');
}

/** 解析单段：`123`、`1..50`、`1`（1-based 闭区间 → 0-based 半开） */
function parseSimpleSegment(text: string, len: number, topo: Topology): Interval0 | null {
  const rangeMatch = /^(\d+)\.\.(\d+)$/.exec(text);
  if (rangeMatch !== null) {
    const a = Number.parseInt(rangeMatch[1], 10);
    const b = Number.parseInt(rangeMatch[2], 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return null;
    }
    // 环状序列的 a > b 表示跨原点（如 10503..2）：end 超过 len，保持 start < end
    if (a > b && topo === 'circular' && len > 0) {
      return { start: a - 1, end: len + b };
    }
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return { start: lo - 1, end: hi };
  }
  const singleMatch = /^(\d+)$/.exec(text);
  if (singleMatch !== null) {
    const v = Number.parseInt(singleMatch[1], 10);
    return { start: v - 1, end: v };
  }
  return null;
}

/** 按顶层逗号切分（忽略括号内的逗号） */
function splitTopLevel(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = '';
  for (const ch of text) {
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
    }
    if (ch === ',' && depth === 0) {
      out.push(buf);
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.length > 0) {
    out.push(buf);
  }
  return out;
}

/**
 * 递归解析 location 字符串为未规范化的 0-based 区间 + 链方向。
 *
 * 支持：`821..1120`、`123`、`complement(...)`、`join(...)`、`order(...)`、
 * 以及 **join/order 内部嵌套 complement 片段**（`join(complement(a..b),complement(c..d))`，
 * INSDC 合法写法，此前会被整条丢弃 → 缺陷 QA-01）。
 */
function parseLocationNode(loc: string, len: number, topo: Topology): ParsedLocation | null {
  const text = cleanLocationText(loc);
  if (text.length === 0) {
    return null;
  }

  const complementMatch = /^complement\((.*)\)$/i.exec(text);
  if (complementMatch !== null) {
    const inner = parseLocationNode(complementMatch[1], len, topo);
    if (inner === null) {
      return null;
    }
    return {
      range: inner.range,
      strand: inner.strand === 0 ? -1 : (-inner.strand as Strand),
      segments: inner.segments,
    };
  }

  const listMatch = /^(?:join|order)\((.*)\)$/i.exec(text);
  if (listMatch !== null) {
    const children: ParsedLocation[] = [];
    for (const part of splitTopLevel(listMatch[1])) {
      const child = parseLocationNode(part, len, topo);
      if (child !== null) {
        children.push(child);
      }
    }
    if (children.length === 0) {
      return null;
    }
    // 跨原点判定：后续片段的起点小于首片段起点 → 认为绕过了原点，整体 +len
    const base = children[0].range.start;
    let maxEnd = Number.NEGATIVE_INFINITY;
    const segments: Range[] = [];
    let allReverse = true;
    for (const child of children) {
      const shift = child.range.start < base ? len : 0;
      maxEnd = Math.max(maxEnd, child.range.end + shift);
      segments.push({ start: child.range.start + shift, end: child.range.end + shift });
      if (child.strand !== -1) {
        allReverse = false;
      }
    }
    return {
      range: { start: base, end: maxEnd },
      strand: allReverse ? -1 : 1,
      segments: segments.length > 1 ? segments : undefined,
    };
  }

  // 顶层逗号列表（部分工具不写 join(...)），按 join 处理
  if (text.includes(',')) {
    return parseLocationNode(`join(${text})`, len, topo);
  }

  const single = parseSimpleSegment(text, len, topo);
  if (single === null) {
    return null;
  }
  return { range: single, strand: 1 };
}

/**
 * GenBank location → 内部 Range。
 * 支持 `821..1120`、`complement(...)`、`join(...)`、`123`、`<1..50`、`>100..200`。
 */
export function parseGenBankLocation(
  loc: string,
  len: number,
  topo: Topology,
): { range: Range; strand: Strand } {
  const detailed = parseGenBankLocationDetailed(loc, len, topo);
  return { range: detailed.range, strand: detailed.strand };
}

/**
 * 与 `parseGenBankLocation` 相同，但额外返回 join/order 的原始分段（供解析器保留）。
 * 分段是 P1 展示能力的预留字段，不影响既有调用方。
 */
export function parseGenBankLocationDetailed(
  loc: string,
  len: number,
  topo: Topology,
): { range: Range; strand: Strand; segments?: Range[] } {
  const parsed = parseLocationNode(loc, len, topo);
  if (parsed === null) {
    return { range: { start: 0, end: 0 }, strand: 1 };
  }
  return {
    range: normalizeRange(parsed.range.start, parsed.range.end, len, topo),
    strand: parsed.strand,
    segments: parsed.segments,
  };
}

/**
 * 内部 Range → GenBank location 字符串（1-based）。
 * 环状跨原点输出 `join(a..len,1..b)`，负链外面套 `complement(...)`。
 */
export function formatGenBankLocation(
  r: Range,
  len: number,
  strand: Strand,
  topo: Topology,
): string {
  const start = Math.max(0, Math.round(r.start));
  let end = Math.max(0, Math.round(r.end));
  if (topo === 'linear') {
    end = Math.min(end, len);
  }
  if (end <= start) {
    // 退化区间写成单碱基，避免产出 `100..99` 这种非法 location
    const base = Math.min(start + 1, Math.max(1, len));
    return strand === -1 ? `complement(${base})` : `${base}`;
  }

  let body: string;
  if (end > len && topo === 'circular') {
    const tail = end - len;
    body = `join(${start + 1}..${len},1..${tail})`;
  } else if (end - start === 1) {
    body = `${start + 1}`;
  } else {
    body = `${start + 1}..${end}`;
  }
  return strand === -1 ? `complement(${body})` : body;
}

/** 线性化窗口：把环状序列从 start 处「剪开」成连续字符串 */
export interface LinearWindow {
  seq: string;
  /** 窗口下标 → 文档坐标 */
  toDoc: (i: number) => number;
  /** 文档坐标 → 窗口下标 */
  fromDoc: (docIndex: number) => number;
}

/** 「把整个序列从 start 处线性化」：引物设计/比对等算法需要一段连续序列 */
export function linearize(
  seq: string,
  start: number,
  length: number,
  topo: Topology,
): LinearWindow {
  const len = seq.length;
  const want = Math.max(0, Math.min(Math.round(length), len));
  const start0 = topo === 'circular' ? wrapIndex(Math.round(start), Math.max(1, len)) : Math.max(0, Math.min(Math.round(start), len));
  const body = sliceRange(seq, { start: start0, end: start0 + want }, topo);
  if (topo === 'linear') {
    return {
      seq: body,
      toDoc: (i: number) => start0 + i,
      fromDoc: (docIndex: number) => docIndex - start0,
    };
  }
  return {
    seq: body,
    toDoc: (i: number) => wrapIndex(start0 + i, Math.max(1, len)),
    fromDoc: (docIndex: number) => wrapIndex(docIndex - start0, Math.max(1, len)),
  };
}

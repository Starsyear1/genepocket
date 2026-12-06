/**
 * 序列基础工具（纯函数，ARCHITECTURE §5.5）。
 * 约定：输入可能大小写混杂，算法内部先 toUpperCase 再处理；
 * 仅 `sanitizeSequence` / `applyBaseCaseMode` / `reverseComplementKeepCase`
 * 负责保留原始大小写（序列模块按导入原文显示与导出）。
 */
import type { BaseCase } from '../types';

/** IUPAC 互补表；未知字符原样返回（宁可视而不见，也不猜） */
const COMPLEMENT_MAP: Readonly<Record<string, string>> = {
  A: 'T',
  T: 'A',
  U: 'A',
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
  '-': '-',
};

/** 单碱基互补（支持 IUPAC，未知字符原样） */
export function complement(seq: string): string {
  let out = '';
  const upper = seq.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i];
    out += COMPLEMENT_MAP[ch] ?? ch;
  }
  return out;
}

/** 反向互补 */
export function reverseComplement(seq: string): string {
  const upper = seq.toUpperCase();
  let out = '';
  for (let i = upper.length - 1; i >= 0; i -= 1) {
    const ch = upper[i];
    out += COMPLEMENT_MAP[ch] ?? ch;
  }
  return out;
}

/** 去空白/数字/换行，保留原始大小写，非 [A-Za-z-] 丢弃 */
export function sanitizeSequence(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '-') {
      out += ch;
      continue;
    }
    const code = raw.charCodeAt(i);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      out += ch;
    }
  }
  return out;
}

/** 按视图模式转换整段序列大小写；original 原样返回 */
export function applyBaseCaseMode(seq: string, mode: BaseCase): string {
  if (mode === 'upper') {
    return seq.toUpperCase();
  }
  if (mode === 'lower') {
    return seq.toLowerCase();
  }
  return seq;
}

/** 反向互补但保留每个碱基原有大小写（序列模块 original 模式用） */
export function reverseComplementKeepCase(seq: string): string {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i -= 1) {
    const ch = seq[i];
    const upper = ch.toUpperCase();
    const mapped = COMPLEMENT_MAP[upper] ?? ch;
    out += ch !== upper ? mapped.toLowerCase() : mapped;
  }
  return out;
}

/**
 * 取某个位置碱基的大小写风格（插入 / 替换时决定新碱基大小写）。
 * 该位是 `-` 或未知字符时，先向前、再向后找最近的字母；都没有则大写。
 */
export function caseStyleAt(seq: string, index: number): 'upper' | 'lower' {
  if (seq.length === 0) {
    return 'upper';
  }
  const start = Math.max(0, Math.min(seq.length - 1, index));
  const isLetter = (ch: string): boolean => /[A-Za-z]/.test(ch);
  if (isLetter(seq[start])) {
    return seq[start] === seq[start].toUpperCase() ? 'upper' : 'lower';
  }
  for (let i = start - 1; i >= 0; i -= 1) {
    if (isLetter(seq[i])) {
      return seq[i] === seq[i].toUpperCase() ? 'upper' : 'lower';
    }
  }
  for (let i = start + 1; i < seq.length; i += 1) {
    if (isLetter(seq[i])) {
      return seq[i] === seq[i].toUpperCase() ? 'upper' : 'lower';
    }
  }
  return 'upper';
}

/** 按 upper/lower 转换一段文本 */
export function applyCaseStyle(text: string, style: 'upper' | 'lower'): string {
  return style === 'upper' ? text.toUpperCase() : text.toLowerCase();
}

/**
 * 插入 / 替换 / 粘贴时的碱基大小写：
 * - 大写视图 → 全部大写；小写视图 → 全部小写；
 * - 随原始文件 → 跟随编辑位置附近已有碱基的大小写（导入原文风格）。
 */
export function applyEditCase(
  sequence: string,
  at: number,
  text: string,
  mode: BaseCase,
): string {
  if (mode === 'upper') {
    return text.toUpperCase();
  }
  if (mode === 'lower') {
    return text.toLowerCase();
  }
  return applyCaseStyle(text, caseStyleAt(sequence, at));
}

const ACGT = new Set(['A', 'C', 'G', 'T']);

/**
 * GC 含量（% 0..100，1 位小数）。
 * 没有任何可计碱基（含全是 N 或全是 `-`）→ null：宁可不说，不给错数。
 */
export function gcContent(seq: string): number | null {
  const upper = seq.toUpperCase();
  let gc = 0;
  let counted = 0;
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i];
    if (ch === 'G' || ch === 'C') {
      gc += 1;
      counted += 1;
    } else if (ch === 'A' || ch === 'T') {
      counted += 1;
    }
  }
  if (counted === 0) {
    return null;
  }
  return Math.round((gc / counted) * 1000) / 10;
}

/** 是否存在长度 >= n 的同聚物（A/T/G/C 任意一种） */
export function hasHomopolymer(seq: string, n = 5): boolean {
  return longestRun(seq) >= n;
}

/** 最长同碱基连续长度 */
export function longestRun(seq: string): number {
  const upper = seq.toUpperCase();
  let best = 0;
  let run = 0;
  let prev = '';
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper[i];
    if (ch === prev) {
      run += 1;
    } else {
      run = 1;
      prev = ch;
    }
    if (run > best) {
      best = run;
    }
  }
  return best;
}

/** 序列是否只含 ACGT（Tm / 比对等算法要求） */
export function isPlainAcgt(seq: string): boolean {
  if (seq.length === 0) {
    return false;
  }
  const upper = seq.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    if (!ACGT.has(upper[i])) {
      return false;
    }
  }
  return true;
}

/** FNV-1a 32 位十六进制，用于 SourceInfo 完整性校验 */
export function fnv1a(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    // 乘 16777619（用移位避免大整数溢出误差）
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 字符串 → FNV-1a（内部用 TextEncoder，Node 与浏览器都可用） */
export function fnv1aOfString(text: string): string {
  return fnv1a(new TextEncoder().encode(text));
}

/**
 * 局部反向互补匹配的最长连续长度（用于引物二聚体判定）。
 * 返回 a 与 b 在任意错位下互补配对的最长连续碱基数。
 */
export function longestComplementaryRun(a: string, b: string, maxRun = 12): number {
  const x = a.toUpperCase();
  const y = b.toUpperCase();
  let best = 0;
  const n = x.length;
  const m = y.length;
  for (let offset = -(m - 1); offset < n; offset += 1) {
    let run = 0;
    for (let i = 0; i < n; i += 1) {
      const j = i - offset;
      if (j < 0 || j >= m) {
        continue;
      }
      const pair = COMPLEMENT_MAP[y[j]] ?? '';
      if (pair !== '' && pair === x[i]) {
        run += 1;
        if (run > best) {
          best = run;
          if (best >= maxRun) {
            return maxRun;
          }
        }
      } else {
        run = 0;
      }
    }
  }
  return best;
}

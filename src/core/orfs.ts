/**
 * ORF（开放阅读框）预测：六框扫描 ATG…终止密码子。
 *
 * 纯函数、O(n)。正链扫 frame 0–2，负链对反向互补序列扫完后把坐标映射回正链。
 * 环状序列按「双份序列」扫描：0 与序列末端都不是边界，跨原点 ORF 的 end 会 > seqLength。
 * 末端缺终止子的 ORF 也返回（hasStop=false），由调用方决定是否展示。
 */
import { reverseComplement } from './seq';
import type { Strand } from '../types';

export interface Orf {
  /** 起点（0-based 含，ATG 的 A；始终在正链坐标系） */
  start: number;
  /** 终点（0-based 不含，终止子之后；始终在正链坐标系） */
  end: number;
  strand: Strand;
  /** 相对所在链的读码框偏移（0/1/2） */
  frame: 0 | 1 | 2;
  /** 氨基酸数（不含终止子） */
  aaLength: number;
  /** true = 找到了终止子（完整）；false = 读到序列末端还没遇到终止子 */
  hasStop: boolean;
}

const STOP_CODONS = new Set(['TAA', 'TAG', 'TGA']);

interface RawOrf {
  start: number;
  end: number;
  frame: 0 | 1 | 2;
  hasStop: boolean;
}

/** 在单条序列上按 3 个 frame 扫描（用于正链或反向互补串） */
function scanStrand(
  seq: string,
  minAa: number,
  startCodons: ReadonlySet<string>,
): RawOrf[] {
  const out: RawOrf[] = [];
  const len = seq.length;
  for (let frame = 0 as 0 | 1 | 2; frame < 3; frame = (frame + 1) as 0 | 1 | 2) {
    let atg = -1;
    for (let i = frame; i + 3 <= len; i += 3) {
      const codon = seq.slice(i, i + 3).toUpperCase();
      if (atg < 0) {
        if (startCodons.has(codon)) {
          atg = i;
        }
        continue;
      }
      if (STOP_CODONS.has(codon)) {
        const aa = (i - atg) / 3 - 1; // 不含 ATG 与终止子
        if (aa >= minAa) {
          out.push({ start: atg, end: i + 3, frame, hasStop: true });
        }
        atg = -1;
      }
    }
    // 末端缺终止子的 ORF
    if (atg >= 0) {
      const usable = len - atg;
      const aa = Math.floor(usable / 3) - 1; // 不含 ATG
      if (aa >= minAa) {
        out.push({ start: atg, end: atg + aa * 3, frame, hasStop: false });
      }
    }
  }
  return out;
}

export interface FindOrfsOptions {
  /** 最少氨基酸数，默认 50 */
  minAa?: number;
  /** 是否包含末端缺终止子的 ORF，默认 true */
  includePartial?: boolean;
  /** 起始密码子集合，默认 ['ATG'] */
  startCodons?: readonly string[];
  /** 是否扫描正向链，默认 true */
  forward?: boolean;
  /** 是否扫描反向链，默认 true */
  reverse?: boolean;
  /** 环状序列：0 与序列末端不是边界，ORF 可跨原点（end 可能 > 序列长度） */
  circular?: boolean;
}

/** 六框 ORF 扫描；按氨基酸数降序，同长按起点升序 */
export function findOrfs(sequence: string, options?: FindOrfsOptions): Orf[] {
  const minAa = Math.max(1, options?.minAa ?? 50);
  const includePartial = options?.includePartial ?? true;
  const startCodons = new Set(
    (options?.startCodons ?? ['ATG']).map((codon) => codon.toUpperCase()),
  );
  const forward = options?.forward ?? true;
  const reverse = options?.reverse ?? true;
  const circular = options?.circular ?? false;
  const len = sequence.length;
  if (len < minAa * 3 + 3 || (!forward && !reverse)) {
    return [];
  }
  const upper = sequence.toUpperCase();
  // 环状：把序列接成两份再线性扫描，起点落在第二份的结果是重复项，过滤即可。
  // 这样跨原点的 ORF 能正常找到终止子，不会误报「末端缺终止子」。
  const scanSource = circular ? upper + upper : upper;
  /** 环状无终止子的读框最多读一圈（向下取整到完整密码子） */
  const clipPartial = (raw: RawOrf): RawOrf => {
    if (!circular) {
      return raw;
    }
    if (raw.start >= len) {
      return { ...raw, start: -1 };
    }
    if (raw.hasStop) {
      return raw;
    }
    const maxEnd = raw.start + Math.floor(len / 3) * 3;
    return { ...raw, end: Math.min(raw.end, maxEnd) };
  };

  const result: Orf[] = [];
  if (forward) {
    for (const scanned of scanStrand(scanSource, minAa, startCodons)) {
      const raw = clipPartial(scanned);
      if (raw.start < 0) {
        continue;
      }
      if (raw.hasStop || includePartial) {
        const codons = (raw.end - raw.start) / 3;
        const aaLength = raw.hasStop ? codons - 2 : codons - 1;
        if (aaLength < minAa) {
          continue;
        }
        result.push({
          start: raw.start,
          end: raw.end,
          strand: 1,
          frame: raw.frame,
          // span 含 ATG 与终止子：N = 总密码子 - 2；缺终止子时 N = 总密码子 - 1
          aaLength,
          hasStop: raw.hasStop,
        });
      }
    }
  }

  if (reverse) {
    const rc = reverseComplement(upper);
    const rcSource = circular ? rc + rc : rc;
    for (const scanned of scanStrand(rcSource, minAa, startCodons)) {
      const raw = clipPartial(scanned);
      if (raw.start < 0) {
        continue;
      }
      if (!raw.hasStop && !includePartial) {
        continue;
      }
      // 反向互补串坐标 → 正链坐标：rc[i] 对应正链 len-1-i
      let start = len - raw.end;
      let end = len - raw.start;
      // 环状跨原点：起点落到负坐标时整体前移一圈，保证 start 在 [0, len)
      if (start < 0) {
        start += len;
        end += len;
      }
      const codons = (raw.end - raw.start) / 3;
      const aaLength = raw.hasStop ? codons - 2 : codons - 1;
      if (aaLength < minAa) {
        continue;
      }
      result.push({
        start,
        end,
        strand: -1,
        frame: raw.frame,
        aaLength,
        hasStop: raw.hasStop,
      });
    }
  }

  result.sort((a, b) => b.aaLength - a.aaLength || a.start - b.start);
  return result;
}

/** 简单 ORF 命名：ORF-<起点1based> */
export function orfLabel(orf: Orf): string {
  return `ORF-${orf.start + 1}${orf.strand === -1 ? 'R' : ''}`;
}

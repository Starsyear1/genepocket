/**
 * 自动注释：在序列中查找内置 / 自定义标签库的 DNA 序列。
 *
 * - 正向链直接匹配；反向链用检索序列的反向互补匹配，命中区间相同但记为 -1 链；
 * - 环状序列允许命中跨原点（end 可 > seqLength）；
 * - `extendToOrf` 的标签（长 CDS 只存了起始片段）会向上下游扩展到完整 ORF；
 * - 已存在同名标注且区间重叠的命中会被跳过，避免重复注释。
 */
import type { FeatureLibCategory, FeatureLibraryEntry } from '../data/featureLibrary';
import type { Feature, FeatureType, Topology } from '../types';

import { reverseComplement } from './seq';

export interface AnnotationCandidate {
  entryId: string;
  name: string;
  type: FeatureType;
  category: FeatureLibCategory;
  /** 0-based 含 */
  start: number;
  /** 0-based 不含；环状可 > seqLength */
  end: number;
  strand: 1 | -1;
  note?: string;
}

/** IUPAC 简并码 → 正则字符类 */
const IUPAC_PATTERN: Record<string, string> = {
  A: 'A',
  C: 'C',
  G: 'G',
  T: 'T',
  R: '[AG]',
  Y: '[CT]',
  S: '[GC]',
  W: '[AT]',
  K: '[GT]',
  M: '[AC]',
  B: '[CGT]',
  D: '[AGT]',
  H: '[ACT]',
  V: '[ACG]',
  N: '[ACGT]',
};

const START_CODONS = new Set(['ATG', 'GTG', 'TTG']);
const STOP_CODONS = new Set(['TAA', 'TAG', 'TGA']);

/** 找到所有命中起点（允许重叠） */
function findMotifStarts(search: string, motif: string): number[] {
  const out: number[] = [];
  if (/^[ACGT]+$/.test(motif)) {
    let from = 0;
    for (;;) {
      const index = search.indexOf(motif, from);
      if (index < 0) {
        break;
      }
      out.push(index);
      from = index + 1;
      if (out.length >= 500) {
        break;
      }
    }
    return out;
  }
  const pattern = [...motif].map((ch) => IUPAC_PATTERN[ch] ?? '[ACGT]').join('');
  const regex = new RegExp(`(?=(${pattern}))`, 'g');
  let match = regex.exec(search);
  while (match !== null && out.length < 500) {
    out.push(match.index);
    regex.lastIndex = match.index + 1;
    match = regex.exec(search);
  }
  return out;
}

/** 把命中扩展到完整 ORF（同一读框内向上找起始密码子、向下找终止密码子） */
function extendHitToOrf(
  seq: string,
  hitStart: number,
  hitEnd: number,
  strand: 1 | -1,
): { start: number; end: number } {
  const oriented = strand === 1 ? seq : reverseComplement(seq);
  const os = strand === 1 ? hitStart : seq.length - hitEnd;
  const oe = os + (hitEnd - hitStart);
  if (os < 0 || oe > oriented.length) {
    return { start: hitStart, end: hitEnd };
  }

  const frame = os % 3;
  let start = os;
  let foundStart = START_CODONS.has(oriented.slice(os, os + 3));
  if (!foundStart) {
    for (let pos = os - 3; pos >= frame && os - pos <= 1500; pos -= 3) {
      const codon = oriented.slice(pos, pos + 3);
      if (STOP_CODONS.has(codon)) {
        break;
      }
      if (START_CODONS.has(codon)) {
        start = pos;
        foundStart = true;
        break;
      }
    }
  }

  // 找不到起始密码子时不强行扩展，避免把随机命中标成完整基因
  if (!foundStart) {
    return { start: hitStart, end: hitEnd };
  }

  let end = -1;
  for (let pos = start; pos + 3 <= oriented.length && pos - start <= 6000; pos += 3) {
    const codon = oriented.slice(pos, pos + 3);
    if (STOP_CODONS.has(codon)) {
      end = pos + 3;
      break;
    }
  }

  // 找不到终止密码子时保留原始命中区间，不生成没有终止子的“完整 ORF”
  if (end < 0) {
    return { start: hitStart, end: hitEnd };
  }

  if (strand === 1) {
    return { start, end };
  }
  return { start: seq.length - end, end: seq.length - start };
}

/** 两个区间是否重叠（按线性处理；跨原点区间只做保守判断） */
function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** 类型归组：同组且高度重叠视为「该区域已有注释」 */
const TYPE_GROUP: Record<FeatureType, string> = {
  cds: 'coding',
  resistance: 'coding',
  tag: 'coding',
  promoter: 'promoter',
  terminator: 'terminator',
  ori: 'ori',
  primer_bind: 'binding',
  rbs: 'binding',
  polyA: 'rna',
  ltr: 'rna',
  misc: 'misc',
  other: 'misc',
};

function alreadyAnnotated(
  features: readonly Feature[],
  candidate: AnnotationCandidate,
  seqLength: number,
): boolean {
  const length = Math.max(1, candidate.end - candidate.start);
  return features.some((feature) => {
    if (!overlaps(candidate.start, candidate.end, feature.start, feature.end)) {
      return false;
    }
    const rawOverlap =
      Math.min(candidate.end, feature.end) - Math.max(candidate.start, feature.start);
    // 跨原点时用互补长度估算
    const overlap = rawOverlap <= 0 ? rawOverlap + seqLength : rawOverlap;
    const ratio = overlap / Math.min(length, Math.max(1, feature.end - feature.start));
    const sameName =
      feature.name.trim().toLowerCase() === candidate.name.trim().toLowerCase();
    if (sameName) {
      return ratio >= 0.5;
    }
    // 名称不同但类型同组且几乎完全覆盖：视为已有同类注释，避免重复
    return TYPE_GROUP[feature.type] === TYPE_GROUP[candidate.type] && ratio >= 0.8;
  });
}

export interface AutoAnnotateInput {
  sequence: string;
  topology: Topology;
  features: readonly Feature[];
  entries: readonly FeatureLibraryEntry[];
}

/** 扫描序列，返回拟注释列表（未写入文档） */
export function findAutoAnnotationCandidates(input: AutoAnnotateInput): AnnotationCandidate[] {
  const seq = input.sequence.toUpperCase();
  const seqLength = seq.length;
  if (seqLength === 0) {
    return [];
  }
  const out: AnnotationCandidate[] = [];
  const seen = new Set<string>();

  for (const entry of input.entries) {
    const motif = entry.sequence.toUpperCase();
    if (motif.length === 0) {
      continue;
    }
    const search =
      input.topology === 'circular' && motif.length > 1
        ? seq + seq.slice(0, Math.min(motif.length - 1, seqLength))
        : seq;

    const strands: Array<{ query: string; strand: 1 | -1 }> = [
      { query: motif, strand: 1 },
      { query: reverseComplement(motif), strand: -1 },
    ];

    for (const { query, strand } of strands) {
      for (const start of findMotifStarts(search, query)) {
        if (start >= seqLength) {
          continue;
        }
        const rawEnd = start + motif.length;
        let span = { start, end: Math.min(rawEnd, search.length) };
        if (entry.extendToOrf === true && rawEnd <= seqLength) {
          span = extendHitToOrf(seq, start, rawEnd, strand);
        }
        if (span.end <= span.start) {
          continue;
        }
        const candidate: AnnotationCandidate = {
          entryId: entry.id,
          name: entry.name,
          type: entry.type,
          category: entry.category,
          start: span.start,
          end: span.end,
          strand,
          note: entry.note,
        };
        const key = `${entry.id}|${strand}|${span.start}|${span.end}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        if (alreadyAnnotated(input.features, candidate, seqLength)) {
          continue;
        }
        out.push(candidate);
        if (out.length >= 500) {
          return out;
        }
      }
    }
  }

  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.name.localeCompare(b.name));
}

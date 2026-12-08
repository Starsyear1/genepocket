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

import { translate } from './geneticCode';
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

/** 基因最短氨基酸数（低于此长度不按基因处理） */
const GENE_MIN_AA = 30;

/**
 * 判断标签序列是否为完整基因（ORF）：
 * 长度为 3 的倍数、有起始密码子、有终止密码子、内部无终止子、长度不过短。
 */
export function isGeneSequence(input: string): boolean {
  const seq = input.toUpperCase();
  if (!/^[ACGT]+$/.test(seq) || seq.length % 3 !== 0) {
    return false;
  }
  if (seq.length < GENE_MIN_AA * 3 + 3) {
    return false;
  }
  if (!START_CODONS.has(seq.slice(0, 3)) || !STOP_CODONS.has(seq.slice(-3))) {
    return false;
  }
  const protein = translate(seq, 0);
  return !protein.slice(0, -1).includes('*');
}

/** 判断标签条目是否为完整基因（ORF） */
export function isGeneEntry(entry: FeatureLibraryEntry): boolean {
  return isGeneSequence(entry.sequence);
}

/**
 * 按氨基酸序列寻找基因命中。
 *
 * 参考基因先翻译成蛋白；目标序列六框翻译后检索「去掉首尾氨基酸」的中间片段。
 * 首氨基酸（起始密码子）不参与匹配，终止密码子只要求是任意终止子，
 * 中间氨基酸必须完全一致；DNA 序列仍作为参考来源。
 *
 * 目标序列的六框翻译在单次扫描中只做一次（buildTargetFrames），
 * 参考基因的蛋白中间片段按序列缓存，避免上千条库条目重复翻译。
 */
interface TargetFrame {
  /** 该读框对应的方向链 DNA（用于检查起始 / 终止密码子） */
  oriented: string;
  aa: string;
  frame: 0 | 1 | 2;
  strand: 1 | -1;
}

const geneMiddleCache = new Map<string, string | null>();

/** 参考基因 → 去掉首尾氨基酸的中间片段（非完整基因为 null） */
function geneMiddleOf(entrySequence: string): string | null {
  const cached = geneMiddleCache.get(entrySequence);
  if (cached !== undefined) {
    return cached;
  }
  const gene = entrySequence.toUpperCase();
  if (!isGeneSequence(gene)) {
    geneMiddleCache.set(entrySequence, null);
    return null;
  }
  const middle = translate(gene, 0).slice(1, -1);
  const result = middle.length < Math.max(10, GENE_MIN_AA - 2) ? null : middle;
  geneMiddleCache.set(entrySequence, result);
  return result;
}

/** 目标序列六框翻译（一次扫描复用） */
function buildTargetFrames(seq: string): TargetFrame[] {
  const rc = reverseComplement(seq);
  const frames: TargetFrame[] = [];
  for (const frame of [0, 1, 2] as const) {
    frames.push({ oriented: seq, aa: translate(seq, frame), frame, strand: 1 });
    frames.push({ oriented: rc, aa: translate(rc, frame), frame, strand: -1 });
  }
  return frames;
}

function findGeneHitsInFrames(
  seqLength: number,
  frames: readonly TargetFrame[],
  middle: string,
  topology: Topology,
): Array<{ start: number; end: number; strand: 1 | -1 }> {
  const out: Array<{ start: number; end: number; strand: 1 | -1 }> = [];
  for (const { oriented, aa, frame, strand } of frames) {
    let from = 0;
    for (;;) {
      const index = aa.indexOf(middle, from);
      if (index < 0) {
        break;
      }
      from = index + 1;
      if (index < 1) {
        continue;
      }
      const codonStart = frame + index * 3;
      const stopStart = frame + (index + middle.length) * 3;
      const startCodon = oriented.slice(codonStart - 3, codonStart);
      const stopCodon = oriented.slice(stopStart, stopStart + 3);
      if (!START_CODONS.has(startCodon) || !STOP_CODONS.has(stopCodon)) {
        continue;
      }
      const orientedStart = codonStart - 3;
      const orientedEnd = stopStart + 3;
      if (strand === 1) {
        if (topology !== 'circular' && orientedEnd > seqLength) {
          continue;
        }
        out.push({ start: orientedStart, end: orientedEnd, strand: 1 });
      } else {
        out.push({
          start: seqLength - orientedEnd,
          end: seqLength - orientedStart,
          strand: -1,
        });
      }
    }
  }
  return out;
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
  // 六框翻译只在首次遇到基因条目时计算一次，供全部基因条目复用
  let targetFrames: TargetFrame[] | null = null;

  for (const entry of input.entries) {
    const motif = entry.sequence.toUpperCase();
    if (motif.length === 0) {
      continue;
    }
    const hits: Array<{ start: number; end: number; strand: 1 | -1 }> = [];

    if (isGeneEntry(entry)) {
      // 基因：按氨基酸匹配（同义密码子 / 不同起始与终止密码子均可命中）
      const middle = geneMiddleOf(motif);
      if (middle !== null) {
        targetFrames ??= buildTargetFrames(seq);
        hits.push(...findGeneHitsInFrames(seqLength, targetFrames, middle, input.topology));
      }
    } else {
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
          if (span.end > span.start) {
            hits.push({ ...span, strand });
          }
        }
      }
    }

    for (const hit of hits) {
      const candidate: AnnotationCandidate = {
        entryId: entry.id,
        name: entry.name,
        type: entry.type,
        category: entry.category,
        start: hit.start,
        end: hit.end,
        strand: hit.strand,
        note: entry.note,
      };
      const key = `${entry.id}|${hit.strand}|${hit.start}|${hit.end}`;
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

  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.name.localeCompare(b.name));
}

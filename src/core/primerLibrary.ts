/**
 * 引物库匹配与日期格式化。
 *
 * 引物序列统一按 5'→3' 保存；反向引物在模板上以反向互补序列出现。
 * 环状序列允许匹配跨原点（bindEnd 可 > seqLength）。
 */
import type { Primer, PrimerLibraryEntry, Topology, UniversalPrimerEntry } from '../types';

export const PRIMER_IUPAC = 'ACGTURYSWKMBDHVN';

/** 规范化引物序列：大写、去空白、U→T；无效字符丢弃 */
export function normalizePrimerSequence(input: string): string {
  return input.toUpperCase().replace(/[^ACGTURYSWKMBDHVN]/g, '').replace(/U/g, 'T');
}

/** 引物日期显示：年/月/日 时:分:秒 */
export function formatPrimerLibraryDate(timestamp: number): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`;
}

const COMPLEMENT: Readonly<Record<string, string>> = {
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
};

export function reverseComplementPrimer(sequence: string): string {
  let out = '';
  for (let i = sequence.length - 1; i >= 0; i -= 1) {
    out += COMPLEMENT[sequence[i]] ?? 'N';
  }
  return out;
}

export interface PrimerBinding {
  start: number;
  end: number;
  strand: 1 | -1;
}

/** 在模板上查找引物的所有结合位点（正链 + 反向互补链） */
export function findPrimerBindings(
  template: string,
  primerSequence: string,
  topology: Topology,
): PrimerBinding[] {
  const primer = normalizePrimerSequence(primerSequence);
  if (primer.length === 0 || template.length === 0) {
    return [];
  }
  const seq = template.toUpperCase();
  const search = topology === 'circular' ? seq + seq.slice(0, Math.max(0, primer.length - 1)) : seq;
  const out: PrimerBinding[] = [];
  const pushHits = (needle: string, strand: 1 | -1): void => {
    let from = 0;
    while (from <= search.length - needle.length) {
      const index = search.indexOf(needle, from);
      if (index < 0) {
        break;
      }
      if (index < seq.length) {
        out.push({ start: index, end: index + needle.length, strand });
      }
      from = index + 1;
    }
  };
  pushHits(primer, 1);
  pushHits(reverseComplementPrimer(primer), -1);
  const seen = new Set<string>();
  return out.filter((item) => {
    const key = `${item.start}|${item.end}|${item.strand}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export interface PrimerLibraryMatch extends PrimerBinding {
  entry: PrimerLibraryEntry;
}

/** 文档里是否已有「相同序列 + 相同/高度重叠结合位点」的引物（不比较名称） */
function alreadyBound(
  existing: readonly Primer[],
  sequence: string,
  start: number,
  end: number,
  strand: 1 | -1,
): boolean {
  return existing.some((primer) => {
    if (
      normalizePrimerSequence(primer.sequence) !== sequence ||
      primer.strand !== strand
    ) {
      return false;
    }
    if (primer.bindStart === start) {
      return true;
    }
    const overlap =
      Math.min(primer.bindEnd, end) - Math.max(primer.bindStart, start);
    return overlap >= Math.min(primer.bindEnd - primer.bindStart, end - start) * 0.8;
  });
}

/** 扫描引物库：返回尚未存在于文档中的候选（按序列 + 位置判重，避免改名后重复注释） */
export function matchPrimerLibrary(
  template: string,
  entries: readonly PrimerLibraryEntry[],
  topology: Topology,
  existing: readonly Primer[],
): PrimerLibraryMatch[] {
  const out: PrimerLibraryMatch[] = [];
  for (const entry of entries) {
    for (const binding of findPrimerBindings(template, entry.sequence, topology)) {
      if (alreadyBound(existing, entry.sequence, binding.start, binding.end, binding.strand)) {
        continue;
      }
      out.push({ ...binding, entry });
    }
  }
  const seen = new Set<string>();
  return out.filter((item) => {
    const key = `${item.entry.id}|${item.start}|${item.strand}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export interface UniversalPrimerOption {
  libraryId: string;
  libraryName: string;
  entry: UniversalPrimerEntry;
}

export interface UniversalPrimerMatch extends PrimerBinding {
  /** 用于合并同名重复来源的规范化序列 */
  sequence: string;
  /** 默认展示来源（options[0]） */
  libraryId: string;
  libraryName: string;
  entry: UniversalPrimerEntry;
  /** 同序列同位置在多个通用库中出现的全部来源 */
  options: UniversalPrimerOption[];
}

/**
 * 扫描通用引物库（多个库）。
 *
 * - 相同序列 + 相同结合位点跨库合并为一条候选，来源放在 options；
 * - 文档中已有相同序列（不论来源）的引物时视为已注释，不再返回；
 * - `blockedSequences` 中的序列（自定义引物库已收录）也视为已注释。
 */
export function matchUniversalPrimers(
  template: string,
  libraries: readonly {
    id: string;
    name: string;
    entries: readonly UniversalPrimerEntry[];
  }[],
  topology: Topology,
  existing: readonly Primer[],
  blockedSequences: ReadonlySet<string> = new Set(),
): UniversalPrimerMatch[] {
  const groups = new Map<string, UniversalPrimerMatch>();
  for (const library of libraries) {
    for (const entry of library.entries) {
      const sequence = normalizePrimerSequence(entry.sequence);
      if (sequence.length === 0) {
        continue;
      }
      if (blockedSequences.has(sequence)) {
        continue;
      }
      for (const binding of findPrimerBindings(template, entry.sequence, topology)) {
        if (alreadyBound(existing, sequence, binding.start, binding.end, binding.strand)) {
          continue;
        }
        const key = `${sequence}|${binding.start}|${binding.strand}`;
        const option: UniversalPrimerOption = {
          libraryId: library.id,
          libraryName: library.name,
          entry: {
            ...entry,
            sequence,
          },
        };
        const current = groups.get(key);
        if (current === undefined) {
          groups.set(key, {
            ...binding,
            sequence,
            libraryId: library.id,
            libraryName: library.name,
            entry: option.entry,
            options: [option],
          });
        } else if (
          !current.options.some(
            (item) =>
              item.libraryId === option.libraryId && item.entry.id === option.entry.id,
          )
        ) {
          current.options.push(option);
        }
      }
    }
  }
  return [...groups.values()];
}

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

/** 3' 端最少精确配对的碱基数（低于这个长度误报太多） */
const MIN_ANCHOR = 15;

/** 引物允许 5' 端有尾巴时，3' 端至少要占整条引物的比例 */
const MIN_ANCHOR_RATIO = 0.5;

/** 在（可能补过一圈的）模板串里找出 needle 的全部起点，只保留落在原序列内的 */
function findStarts(search: string, limit: number, needle: string): number[] {
  const out: number[] = [];
  let from = 0;
  while (from <= search.length - needle.length) {
    const index = search.indexOf(needle, from);
    if (index < 0) {
      break;
    }
    if (index < limit) {
      out.push(index);
    }
    from = index + 1;
  }
  return out;
}

/**
 * 在模板上查找引物的所有结合位点（正链 + 反向互补链）。
 *
 * 先按整条引物精确匹配；整条找不到时再按「3' 端锚点 + 向左/右延伸」匹配，
 * 允许 5' 端带接头尾巴（Golden Gate / Gibson 引物常见，尾巴不退火）。
 * 这种情况下返回的区间只覆盖真正配对的部分。
 */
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
  const length = seq.length;
  const circular = topology === 'circular';
  const search =
    topology === 'circular' ? seq + seq.slice(0, Math.max(0, primer.length - 1)) : seq;
  const rc = reverseComplementPrimer(primer);

  const collect = (needle: string, strand: 1 | -1): PrimerBinding[] =>
    findStarts(search, length, needle).map((start) => ({
      start,
      end: start + needle.length,
      strand,
    }));

  const exact = [...collect(primer, 1), ...collect(rc, -1)];
  if (exact.length > 0 || primer.length <= MIN_ANCHOR) {
    return dedupeBindings(exact);
  }

  // 5' 端有尾巴：只用 3' 端锚点定位，再按引物剩余碱基向外延伸（尾巴不参与配对）
  const anchor = primer.slice(primer.length - MIN_ANCHOR);
  const minMatched = Math.max(MIN_ANCHOR, Math.ceil(primer.length * MIN_ANCHOR_RATIO));
  const baseAt = (index: number): string | null => {
    if (index >= 0 && index < length) {
      return seq[index];
    }
    if (circular) {
      const wrapped = ((index % length) + length) % length;
      return seq[wrapped];
    }
    return null;
  };

  const loose: PrimerBinding[] = [];
  // 正向：锚点在低坐标侧，5' 端继续往低坐标延伸
  for (const start of findStarts(search, length, anchor)) {
    let matched = MIN_ANCHOR;
    while (matched < primer.length) {
      const base = baseAt(start - (matched - MIN_ANCHOR) - 1);
      if (base === null || base !== primer[primer.length - 1 - matched]) {
        break;
      }
      matched += 1;
    }
    if (matched >= minMatched) {
      const from = Math.max(0, start - (matched - MIN_ANCHOR));
      loose.push({ start: from, end: start + MIN_ANCHOR, strand: 1 });
    }
  }
  // 反向：锚点的反向互补在低坐标侧，5' 端继续往高坐标延伸
  const rcAnchor = reverseComplementPrimer(anchor);
  for (const start of findStarts(search, length, rcAnchor)) {
    let matched = MIN_ANCHOR;
    while (matched < primer.length) {
      const base = baseAt(start + matched);
      const want = COMPLEMENT[primer[primer.length - 1 - matched]] ?? 'N';
      if (base === null || base !== want) {
        break;
      }
      matched += 1;
    }
    if (matched >= minMatched) {
      loose.push({
        start,
        end: Math.min(search.length, start + matched),
        strand: -1,
      });
    }
  }
  return dedupeBindings(loose);
}

function dedupeBindings(items: PrimerBinding[]): PrimerBinding[] {
  const seen = new Set<string>();
  return items.filter((item) => {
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
      // 自动注释只收整条引物完全配对的位点：带 5′ 接头尾巴、只退火一部分的
      // （例如 34 bp 只有 18 bp 配对）不进候选，避免把测序/组装接头当引物注释。
      if (binding.end - binding.start !== entry.sequence.length) {
        continue;
      }
      if (alreadyBound(existing, entry.sequence, binding.start, binding.end, binding.strand)) {
        continue;
      }
      out.push({ ...binding, entry });
    }
  }
  const seen = new Set<string>();
  return out.filter((item) => {
    const key = `${item.entry.id}|${item.entry.sequence}|${item.start}|${item.end}|${item.strand}`;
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

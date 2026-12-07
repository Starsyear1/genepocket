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

/** 扫描引物库：返回尚未存在于文档中的候选 */
export function matchPrimerLibrary(
  template: string,
  entries: readonly PrimerLibraryEntry[],
  topology: Topology,
  existing: readonly Primer[],
): PrimerLibraryMatch[] {
  const existingKeys = new Set(
    existing.map((p) => `${p.name.toLowerCase()}|${p.sequence}|${p.bindStart}|${p.strand}`),
  );
  const out: PrimerLibraryMatch[] = [];
  for (const entry of entries) {
    for (const binding of findPrimerBindings(template, entry.sequence, topology)) {
      const key = `${entry.name.toLowerCase()}|${entry.sequence}|${binding.start}|${binding.strand}`;
      if (existingKeys.has(key)) {
        continue;
      }
      existingKeys.add(key);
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

export interface UniversalPrimerMatch extends PrimerBinding {
  libraryId: string;
  libraryName: string;
  entry: UniversalPrimerEntry;
}

/** 扫描通用引物库（多个库） */
export function matchUniversalPrimers(
  template: string,
  libraries: readonly {
    id: string;
    name: string;
    entries: readonly UniversalPrimerEntry[];
  }[],
  topology: Topology,
  existing: readonly Primer[],
): UniversalPrimerMatch[] {
  const existingKeys = new Set(
    existing
      .filter((p) => p.universal !== undefined)
      .map(
        (p) =>
          `${p.universal!.libraryId}|${p.universal!.entryId}|${p.bindStart}|${p.strand}`,
      ),
  );
  const out: UniversalPrimerMatch[] = [];
  for (const library of libraries) {
    for (const entry of library.entries) {
      for (const binding of findPrimerBindings(template, entry.sequence, topology)) {
        const key = `${library.id}|${entry.id}|${binding.start}|${binding.strand}`;
        if (existingKeys.has(key)) {
          continue;
        }
        existingKeys.add(key);
        out.push({
          ...binding,
          libraryId: library.id,
          libraryName: library.name,
          entry,
        });
      }
    }
  }
  return out;
}

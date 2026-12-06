/**
 * 搜索核心（纯函数，无 React / store 依赖）。
 *
 * 三种模式（对应 SearchBar 分段控件）：
 * - dna   ：IUPAC 简并碱基匹配（R/Y/S/W/K/M/B/D/H/V/N），大小写不敏感；
 * - aa    ：单字母氨基酸序列，6 个读框（正向 3 + 反向 3）翻译后查找，
 *           命中映射回核酸坐标（每个 AA 对应 3 bp）；
 * - label ：特征名 / label / gene / product 限定符 / 类型名的子串匹配。
 *
 * 坐标铁律：返回命中一律 0-based 半开区间语义（start = 命中核酸起点，length = 覆盖核酸长度）。
 */
import type { Feature, FeatureType } from '../types';
import { findApproxAll } from './approxMatch';
import { reverseComplement } from './seq';
import { translate } from './geneticCode';

export type SearchMode = 'dna' | 'aa' | 'label';

/** 搜索方向：仅正向链 / 仅反向互补链 / 双向（默认） */
export type SearchDirection = 'forward' | 'reverse' | 'both';

/** 单个序列命中 */
export interface SequenceHit {
  /** 0-based 命中核酸起点 */
  start: number;
  /** 单个命中覆盖的核酸长度（DNA = 查询长度；AA = 3 × AA 长度） */
  length: number;
  /** 读框标签（AA 模式：'+1'..'-3'；DNA 模式：null） */
  frame: string | null;
}

/** 近似命中：在 SequenceHit 之上带差异明细 */
export interface ApproxSequenceHit extends SequenceHit {
  /** 替换位点（0-based 绝对坐标） */
  mismatches: number[];
  /** 序列有、查询没有的碱基数 */
  missing: number;
  /** 查询有、序列没有的碱基数 */
  extra: number;
  /** 第一个插入 / 缺失位点（0-based 绝对坐标） */
  indelAt: number | null;
}

/** 标签模式的特征命中 */
export interface LabelHit {
  id: string;
  name: string;
  type: FeatureType;
  color: string;
  /** 0-based 含 */
  start: number;
  /** 0-based 不含 */
  end: number;
}

/** 命中单次扫描上限（与 uiStore 原 MAX_HITS 语义一致，防极端重复序列打爆内存） */
export const MAX_SEARCH_HITS = 500;

/**
 * IUPAC 简并码 → 允许的碱基集合（大写）。
 * 未列出的字符（如 '-'、'X'）按字面量参与匹配。
 */
const IUPAC_SETS: Readonly<Record<string, string>> = {
  R: 'AG',
  Y: 'CT',
  S: 'GC',
  W: 'AT',
  K: 'GT',
  M: 'AC',
  B: 'CGT',
  D: 'AGT',
  H: 'ACT',
  V: 'ACG',
  N: 'ACGT',
};

const PLAIN_ACGT = /^[ACGT]+$/;

/** IUPAC 互补（用于查询序列的反向互补） */
const IUPAC_COMPLEMENT: Readonly<Record<string, string>> = {
  A: 'T',
  C: 'G',
  G: 'C',
  T: 'A',
  U: 'A',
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

/**
 * 清洗粘贴进来的 DNA 查询：
 * - 大小写归一、U → T（RNA 序列直接能搜）；
 * - 去掉空白、数字、引号、箭头、分隔符等格式字符；
 * - 保留所有字母，非法碱基不会被悄悄删掉（避免搜出错误结果）。
 */
export function normalizeDnaQuery(input: string): string {
  return input
    .toUpperCase()
    .replace(/U/g, 'T')
    .replace(/[\s\d'’"“”>|\-–—.,;:/\\_()+[\]]/g, '');
}

/** 查询序列的反向互补（IUPAC 简并码也支持） */
export function reverseComplementQuery(needle: string): string {
  return needle
    .split('')
    .reverse()
    .map((ch) => IUPAC_COMPLEMENT[ch] ?? ch)
    .join('');
}

export interface SequenceSearchResult {
  hits: SequenceHit[];
  /** 精确命中总数（可能大于 hits.length，表示被上限截断） */
  total: number;
}

/**
 * DNA 模式：IUPAC 简并碱基匹配。
 * 查询会先清洗（U→T、去空格/数字/标点），再同时搜正链与反向互补，
 * 所以「复制序列」里的 6 种形式（DNA / RNA、正向 / 反向）粘贴后都能搜到。
 */
export function dnaFindAll(
  sequence: string,
  query: string,
  direction: SearchDirection = 'both',
): SequenceSearchResult {
  const needle = normalizeDnaQuery(query);
  if (needle.length === 0) {
    return { hits: [], total: 0 };
  }
  const haystack = sequence.toUpperCase();
  const forward = findDnaExact(haystack, needle);
  if (direction === 'forward') {
    return forward;
  }
  const rcNeedle = reverseComplementQuery(needle);
  if (rcNeedle === needle) {
    return forward;
  }
  const reverse = findDnaExact(haystack, rcNeedle);
  if (direction === 'reverse') {
    return reverse;
  }
  const merged = [...forward.hits, ...reverse.hits].sort((a, b) => a.start - b.start);
  const seen = new Set<string>();
  const hits: SequenceHit[] = [];
  for (const hit of merged) {
    const key = `${hit.start}:${hit.length}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (hits.length < MAX_SEARCH_HITS) {
      hits.push(hit);
    }
  }
  return { hits, total: forward.total + reverse.total };
}

/** 单方向精确匹配（不做清洗、不做反向互补） */
function findDnaExact(haystack: string, needle: string): SequenceSearchResult {
  const hits: SequenceHit[] = [];
  let total = 0;

  if (PLAIN_ACGT.test(needle)) {
    // 快路径：行为与历史 indexOf 实现完全一致（含重叠命中）
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) {
        break;
      }
      total += 1;
      if (hits.length < MAX_SEARCH_HITS) {
        hits.push({ start: at, length: needle.length, frame: null });
      }
      from = at + 1;
    }
    return { hits, total };
  }

  // 慢路径：简并码逐字符集合匹配
  const sets: Array<(ch: string) => boolean> = [];
  for (let i = 0; i < needle.length; i += 1) {
    const ch = needle[i];
    const allowed = IUPAC_SETS[ch];
    if (allowed !== undefined) {
      sets.push((c) => allowed.includes(c));
    } else {
      const literal = ch;
      sets.push((c) => c === literal);
    }
  }
  const last = haystack.length - needle.length;
  for (let i = 0; i <= last; i += 1) {
    let ok = true;
    for (let j = 0; j < sets.length; j += 1) {
      if (!sets[j](haystack[i + j])) {
        ok = false;
        break;
      }
    }
    if (ok) {
      total += 1;
      if (hits.length < MAX_SEARCH_HITS) {
        hits.push({ start: i, length: needle.length, frame: null });
      }
    }
  }
  return { hits, total };
}

/**
 * DNA 近似匹配：允许 maxMismatch 个错配（替换 / 少选 / 多选各算 1），
 * 同样同时搜正链与反向互补链。
 */
export function dnaApproxFindAll(
  sequence: string,
  query: string,
  maxMismatch: number,
  direction: SearchDirection = 'both',
): { hits: ApproxSequenceHit[]; total: number } {
  const needle = normalizeDnaQuery(query);
  if (needle.length === 0 || maxMismatch <= 0) {
    return { hits: [], total: 0 };
  }
  const haystack = sequence.toUpperCase();
  const forward =
    direction === 'reverse' ? [] : findApproxAll(haystack, needle, maxMismatch, MAX_SEARCH_HITS);
  const rcNeedle = reverseComplementQuery(needle);
  const reverse =
    direction === 'forward' || rcNeedle === needle
      ? []
      : findApproxAll(haystack, rcNeedle, maxMismatch, MAX_SEARCH_HITS);
  const merged = [...forward, ...reverse].sort((a, b) => a.start - b.start || b.distance - a.distance);
  const hits: ApproxSequenceHit[] = [];
  const seen = new Set<string>();
  for (const hit of merged) {
    const key = `${hit.start}:${hit.length}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (hits.length >= MAX_SEARCH_HITS) {
      break;
    }
    hits.push({
      start: hit.start,
      length: hit.length,
      frame: null,
      mismatches: hit.mismatches,
      missing: hit.missing,
      extra: hit.extra,
      indelAt: hit.indelAt,
    });
  }
  return { hits, total: hits.length };
}

/** 氨基酸近似匹配：6 读框翻译后近似查找，再映射回核酸坐标 */
export function aaApproxFindAll(
  sequence: string,
  query: string,
  maxMismatch: number,
  direction: SearchDirection = 'both',
): { hits: ApproxSequenceHit[]; total: number } {
  const aaQuery = query.trim().toUpperCase().replace(AA_CHARS, '');
  if (aaQuery.length === 0 || sequence.length === 0 || maxMismatch <= 0) {
    return { hits: [], total: 0 };
  }
  const seqLen = sequence.length;
  const raw: ApproxSequenceHit[] = [];
  const collect = (protein: string, offset: number, reverse: boolean): void => {
    for (const hit of findApproxAll(protein, aaQuery, maxMismatch, MAX_SEARCH_HITS)) {
      const hitLen = hit.length * 3;
      const rcStart = offset + hit.start * 3;
      const start = reverse ? seqLen - (rcStart + hitLen) : rcStart;
      if (start < 0) {
        continue;
      }
      /** 蛋白坐标 → 正链核酸坐标（反向帧需要翻转） */
      const toForward = (proteinPos: number): number => {
        const rcPos = offset + proteinPos * 3;
        return reverse ? seqLen - 1 - rcPos : rcPos;
      };
      const mismatches = hit.mismatches.map((p) => toForward(p));
      raw.push({
        start,
        length: hitLen,
        frame: `${reverse ? '-' : '+'}${offset + 1}`,
        mismatches,
        missing: hit.missing,
        extra: hit.extra,
        indelAt:
          hit.indelAt === null
            ? null
            : Math.min(seqLen - 1, Math.max(0, toForward(hit.indelAt))),
      });
    }
  };
  const rc = reverseComplement(sequence);
  for (let frame = 0 as 0 | 1 | 2; frame < 3; frame = (frame + 1) as 0 | 1 | 2) {
    if (direction !== 'reverse') {
      collect(translate(sequence, frame), frame, false);
    }
    if (direction !== 'forward') {
      collect(translate(rc, frame), frame, true);
    }
  }
  raw.sort((a, b) => a.start - b.start);
  const hits: ApproxSequenceHit[] = [];
  const seen = new Set<number>();
  for (const hit of raw) {
    if (seen.has(hit.start)) {
      continue;
    }
    seen.add(hit.start);
    if (hits.length >= MAX_SEARCH_HITS) {
      break;
    }
    hits.push(hit);
  }
  return { hits, total: hits.length };
}

/** 氨基酸查询清洗：仅保留 A-Z 与 *（终止符） */
const AA_CHARS = /[^A-Z*]/g;

/**
 * 氨基酸模式：6 读框翻译查找。
 * 正向帧 +1/+2/+3 直接在正链上翻译；反向帧 -1/-2/-3 在反向互补链上翻译，
 * 命中再映射回正链坐标（区间随反向翻转）。
 */
export function aaFindAll(
  sequence: string,
  query: string,
  direction: SearchDirection = 'both',
): SequenceSearchResult {
  const aaQuery = query.trim().toUpperCase().replace(AA_CHARS, '');
  if (aaQuery.length === 0 || sequence.length === 0) {
    return { hits: [], total: 0 };
  }
  const seqLen = sequence.length;
  const hitLen = aaQuery.length * 3;
  const raw: SequenceHit[] = [];
  let total = 0;

  const collect = (protein: string, offset: number, reverse: boolean): void => {
    let from = 0;
    for (;;) {
      const at = protein.indexOf(aaQuery, from);
      if (at < 0) {
        break;
      }
      total += 1;
      const rcStart = offset + at * 3;
      // 反向帧：rc 下标 j 对应正链下标 seqLen - 1 - j，区间整体翻转
      const start = reverse ? seqLen - (rcStart + hitLen) : rcStart;
      if (start >= 0) {
        raw.push({ start, length: hitLen, frame: `${reverse ? '-' : '+'}${offset + 1}` });
      }
      from = at + 1;
    }
  };

  const rc = reverseComplement(sequence);
  for (let frame = 0 as 0 | 1 | 2; frame < 3; frame = (frame + 1) as 0 | 1 | 2) {
    if (direction !== 'reverse') {
      collect(translate(sequence, frame), frame, false);
    }
    if (direction !== 'forward') {
      collect(translate(rc, frame), frame, true);
    }
  }

  raw.sort((a, b) => a.start - b.start);
  // 不同读框可能映射出同一核酸起点：去重（保留排序后第一个）
  const hits: SequenceHit[] = [];
  const seen = new Set<number>();
  for (const hit of raw) {
    if (seen.has(hit.start)) {
      continue;
    }
    seen.add(hit.start);
    if (hits.length < MAX_SEARCH_HITS) {
      hits.push(hit);
    }
  }
  return { hits, total };
}

/** 参与 label 匹配的 qualifier key（GenBank 常用） */
const LABEL_QUALIFIER_KEYS = ['label', 'gene', 'product'] as const;

/** qualifier 值 → 字符串数组（兼容 string 与 string[] 两种存储） */
function qualifierValues(raw: string | string[] | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

/**
 * 标签模式：特征名 / label / gene / product 限定符 / 类型名的
 * 大小写不敏感子串匹配。
 */
export function labelFindAll(features: readonly Feature[], query: string): LabelHit[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) {
    return [];
  }
  const out: LabelHit[] = [];
  for (const feature of features) {
    if (feature.hidden === true) {
      continue;
    }
    const match =
      feature.name.toLowerCase().includes(q) ||
      String(feature.type).toLowerCase().includes(q) ||
      LABEL_QUALIFIER_KEYS.some((key) =>
        qualifierValues(feature.qualifiers[key]).some((v) => v.toLowerCase().includes(q)),
      );
    if (match) {
      out.push({
        id: feature.id,
        name: feature.name,
        type: feature.type,
        color: feature.color,
        start: feature.start,
        end: feature.end,
      });
    }
  }
  return out;
}

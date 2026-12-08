/**
 * pLannotate CSV 解析与类型映射（纯函数，无 UI 依赖）。
 *
 * CSV 列（pLannotate 2.x）：
 *   sseqid, start location, end location, strand, percent identity,
 *   full length of feature in db, length of found feature, percent match length,
 *   fragment, database, Feature, Type, Description, sequence
 *
 * 坐标：start location 为 0-based；end location 在部分行（跨原点）会与
 * start + length 相差 1，因此统一用 `start + length of found feature` 计算终点。
 */
import type { FeatureType, Topology } from '../types';

import { translate } from './geneticCode';
import { reverseComplement } from './seq';

/** 一条 pLannotate 注释 */
export interface PlannotateRow {
  seqId: string;
  /** 0-based 起点 */
  start: number;
  /** 0-based 终点（不含）；环状可大于序列长度 */
  end: number;
  strand: 1 | -1;
  identity: number | null;
  coverage: number | null;
  database: string;
  name: string;
  genbankType: string;
  description: string;
  sequence: string;
}

export interface PlannotateParseResult {
  rows: PlannotateRow[];
  /** 缺少必需列时为 true */
  invalidHeader: boolean;
  /** 因缺列 / 坐标非法被跳过的行数 */
  skipped: number;
}

/** 行与当前序列的匹配状态 */
export type PlannotateRowStatus = 'ok' | 'outside' | 'mismatch';

const MAX_ROWS = 5000;

/** RFC 4180 CSV 解析：支持引号、引号内逗号 / 换行、双引号转义 */
function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push(row);
    }
  }
  return rows;
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function cleanText(value: string): string {
  return decodeEntities(value)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toNumber(value: string): number | null {
  const text = value.trim();
  if (text === '') {
    return null;
  }
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function parseStrand(value: string): 1 | -1 | null {
  const text = value.trim().toLowerCase();
  if (text === '1' || text === '+' || text === 'forward' || text === 'plus') {
    return 1;
  }
  if (text === '-1' || text === '-' || text === 'reverse' || text === 'minus') {
    return -1;
  }
  return null;
}

/**
 * 解码 pLannotate 的下载链接。
 *
 * 网页「Download Annotations」生成的是 `data:text/plain;base64,...`，
 * CSV 直接内嵌在链接中，无需联网下载。非 data: 链接返回 null。
 */
export function decodePlannotateDownloadLink(link: string): string | null {
  // 去掉复制时可能带入的引号与换行（base64 本身不含空白）
  const compact = link
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, '');
  if (!/^data:/i.test(compact)) {
    return null;
  }
  const comma = compact.indexOf(',');
  if (comma < 0) {
    return null;
  }
  const meta = compact.slice(5, comma).toLowerCase();
  let payload = compact.slice(comma + 1);
  try {
    payload = decodeURIComponent(payload);
  } catch {
    // 未做百分号编码的链接按原样使用
  }
  if (!meta.includes(';base64')) {
    return payload;
  }
  // 容忍 URL-safe base64 与复制时丢失的 = 填充
  payload = payload.replace(/-/g, '+').replace(/_/g, '/');
  const remainder = payload.length % 4;
  if (remainder === 1) {
    return null;
  }
  if (remainder > 1) {
    payload += '='.repeat(4 - remainder);
  }
  try {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    // 完整的结果 CSV 至少应包含一行表头和一个逗号；否则视为链接被截断
    if (!text.includes(',') || !text.includes('\n')) {
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

const STOP_CODONS = new Set(['TAA', 'TAG', 'TGA']);

/**
 * 把紧邻注释区间外侧的终止密码子纳入区间（按基因链方向）。
 *
 * pLannotate 的区间通常不含终止密码子；若外侧三个碱基正好是终止密码子，
 * 则把区间扩展 3 bp，使 CDS 翻译能包含终止符。
 */
export function includeStopCodon(
  start: number,
  end: number,
  strand: 1 | -1,
  sequence: string,
): { start: number; end: number } {
  const seq = sequence.toUpperCase();
  const seqLen = seq.length;
  if (seqLen === 0 || end <= start) {
    return { start, end };
  }
  const base = (index: number): string => seq[((index % seqLen) + seqLen) % seqLen];
  const triplet = (from: number): string => `${base(from)}${base(from + 1)}${base(from + 2)}`;
  if (strand === 1) {
    if (STOP_CODONS.has(triplet(end))) {
      return { start, end: end + 3 };
    }
    return { start, end };
  }
  // 负链按编码方向读：区间左侧三个碱基的反向互补才是终止密码子
  if (start >= 3) {
    const left = `${base(start - 3)}${base(start - 2)}${base(start - 1)}`;
    if (STOP_CODONS.has(reverseComplement(left))) {
      return { start: start - 3, end };
    }
  }
  return { start, end };
}

/** 解析 pLannotate CSV 文本 */
export function parsePlannotateCsv(text: string): PlannotateParseResult {
  const table = parseCsv(text);
  if (table.length < 2) {
    return { rows: [], invalidHeader: true, skipped: 0 };
  }
  const header = table[0].map(normalizeHeader);
  const indexOf = (...names: string[]): number => {
    for (const name of names) {
      const index = header.indexOf(name);
      if (index >= 0) {
        return index;
      }
    }
    return -1;
  };

  const iStart = indexOf('start location', 'start');
  const iEnd = indexOf('end location', 'end');
  const iStrand = indexOf('strand');
  const iLength = indexOf('length of found feature', 'length');
  const iIdentity = indexOf('percent identity', 'identity');
  const iCoverage = indexOf('percent match length', 'coverage');
  const iDatabase = indexOf('database');
  const iFeature = indexOf('feature', 'name');
  const iType = indexOf('type');
  const iDescription = indexOf('description', 'desc');
  const iSequence = indexOf('sequence');
  const iSeqId = indexOf('sseqid', 'seqid', 'id');

  if (iStart < 0 || iStrand < 0 || (iFeature < 0 && iType < 0)) {
    return { rows: [], invalidHeader: true, skipped: 0 };
  }

  const rows: PlannotateRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (let r = 1; r < table.length && rows.length < MAX_ROWS; r += 1) {
    const cells = table[r];
    const start = toNumber(cells[iStart] ?? '');
    const strand = parseStrand(cells[iStrand] ?? '');
    if (start === null || start < 0 || strand === null) {
      skipped += 1;
      continue;
    }
    const lengthValue = iLength >= 0 ? toNumber(cells[iLength] ?? '') : null;
    const endValue = iEnd >= 0 ? toNumber(cells[iEnd] ?? '') : null;
    const length =
      lengthValue !== null && lengthValue > 0
        ? lengthValue
        : endValue !== null && endValue > start
          ? endValue - start
          : null;
    if (length === null) {
      skipped += 1;
      continue;
    }
    const end = start + length;

    const rawName = iFeature >= 0 ? cleanText(cells[iFeature] ?? '') : '';
    const genbankType = iType >= 0 ? cleanText(cells[iType] ?? '') : '';
    const name = rawName !== '' ? rawName : genbankType !== '' ? genbankType : `Feature ${r}`;
    const key = `${start}|${end}|${strand}|${name.toLowerCase()}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    rows.push({
      seqId: iSeqId >= 0 ? (cells[iSeqId] ?? '').trim() : '',
      start,
      end,
      strand,
      identity: iIdentity >= 0 ? toNumber(cells[iIdentity] ?? '') : null,
      coverage: iCoverage >= 0 ? toNumber(cells[iCoverage] ?? '') : null,
      database: iDatabase >= 0 ? cleanText(cells[iDatabase] ?? '') : '',
      name,
      genbankType,
      description: iDescription >= 0 ? cleanText(cells[iDescription] ?? '') : '',
      sequence: iSequence >= 0
        ? (cells[iSequence] ?? '').toUpperCase().replace(/\s+/g, '')
        : '',
    });
  }

  return { rows, invalidHeader: false, skipped };
}

/** 词边界匹配，避免 "Streptococcus" 命中 "strep" 之类的误判 */
function hasKeyword(text: string, words: readonly string[]): boolean {
  const tokens = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  return words.some((word) => tokens.includes(` ${word} `));
}

const RESISTANCE_WORDS = [
  'ampr',
  'apmr',
  'kanr',
  'cmr',
  'tetr',
  'hygr',
  'puror',
  'zeor',
  'neor',
  'ble',
  'bla',
  'aph',
  'npt',
  'nptii',
  'aad',
  'aac',
  'ant',
  'cat',
  'erm',
  'mph',
  'pac',
  'bar',
  'pat',
  'resistance',
  'chloramphenicol',
  'kanamycin',
  'ampicillin',
  'spectinomycin',
  'streptomycin',
  'gentamicin',
  'hygromycin',
  'puromycin',
  'zeocin',
  'blasticidin',
] as const;

const TAG_WORDS = ['his', 'flag', 'myc', 'ha', 'v5', 'strep', 'gst', 'mbp', 'sumo', 'snap', 'clip'] as const;

const TAG_PATTERN = new RegExp(
  `(?:^|[^a-z])(?:\\d+x)?(?:${TAG_WORDS.join('|')})(?:[^a-z]|$)`,
);

/** 标签名允许数字前缀（6xHis / 3xFLAG / 2xHA），同时避免 "Streptococcus" 命中 strep */
function hasTagKeyword(name: string): boolean {
  return TAG_PATTERN.test(name.toLowerCase());
}

const REPORTER_WORDS = ['gfp', 'rfp', 'cfp', 'yfp', 'bfp', 'luc', 'lacz', 'mcherry', 'killerred'] as const;

/** pLannotate 的 Type 列 → 应用特征类型 */
export function plannotateTypeToFeatureType(row: PlannotateRow): FeatureType {
  const type = row.genbankType.trim().toUpperCase();
  if (type === 'CDS') {
    if (hasKeyword(row.name, RESISTANCE_WORDS)) {
      return 'resistance';
    }
    if (hasTagKeyword(row.name)) {
      return 'tag';
    }
    if (hasKeyword(row.name, REPORTER_WORDS)) {
      return 'cds';
    }
    return 'cds';
  }
  switch (type) {
    case 'PROMOTER':
      return 'promoter';
    case 'TERMINATOR':
      return 'terminator';
    case 'REP_ORIGIN':
    case 'ORIT':
      return 'ori';
    case 'PRIMER_BIND':
      return 'primer_bind';
    case 'RBS':
      return 'rbs';
    case 'POLYA_SIGNAL':
      return 'polyA';
    case 'LTR':
      return 'ltr';
    default:
      return 'misc';
  }
}

/** 序列核对结果 */
export interface PlannotateRowCheck {
  /** 坐标 / 序列是否可用于导入 */
  status: PlannotateRowStatus;
  /** 与当前序列 100% 一致（正链、反链或翻译后的氨基酸完全一致） */
  exact: boolean;
  /** sequence 列是 DNA 还是氨基酸 */
  kind: 'dna' | 'protein' | 'unknown';
  /** 最佳差异比例（0 = 完全一致；null = 无法核对） */
  difference: number | null;
}

/** 只在氨基酸序列里出现、且不属于 DNA IUPAC 字母表的字符 */
const AMINO_ONLY = /[EFILPQXZJO*]/;
const DNA_ALPHABET = /^[ACGTUNRYSWKMBDHV]+$/;

function cleanSequence(input: string): string {
  return input.toUpperCase().replace(/[-.\s]/g, '');
}

function mismatchRatio(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  if (length === 0) {
    return 1;
  }
  let diff = 0;
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) {
      diff += 1;
    }
  }
  return diff / length;
}

/** k-mer 覆盖率（用于存在 indel、长度不一致时的粗略核对） */
function sharedKmerRatio(a: string, b: string, k: number): number {
  if (a.length < k || b.length < k) {
    return 0;
  }
  const set = new Set<string>();
  for (let i = 0; i + k <= b.length; i += 1) {
    set.add(b.slice(i, i + k));
  }
  let total = 0;
  let hit = 0;
  for (let i = 0; i + k <= a.length; i += 1) {
    total += 1;
    if (set.has(a.slice(i, i + k))) {
      hit += 1;
    }
  }
  return total === 0 ? 0 : hit / total;
}

/** 氨基酸序列 vs DNA 六框翻译：返回最小差异比例（0 = 完全一致） */
function bestProteinDifference(aa: string, dna: string): number | null {
  const rc = reverseComplement(dna);
  const frames: string[] = [];
  for (const frame of [0, 1, 2] as const) {
    frames.push(translate(dna, frame));
    frames.push(translate(rc, frame));
  }
  let best: number | null = null;
  for (const frame of frames) {
    if (frame.length < aa.length) {
      continue;
    }
    if (frame.indexOf(aa) >= 0) {
      return 0;
    }
    for (let i = 0; i + aa.length <= frame.length; i += 1) {
      const diff = mismatchRatio(frame.slice(i, i + aa.length), aa);
      if (best === null || diff < best) {
        best = diff;
        if (best === 0) {
          return 0;
        }
      }
    }
  }
  return best;
}

/**
 * 把一行注释与当前序列做核对。
 *
 * - sequence 列是氨基酸时，优先按六框翻译后的氨基酸比对；
 * - DNA 同长度允许 ≤5% 差异，长度不同用 8-mer 覆盖率判断；
 * - exact 只在 100% 一致时为 true（供默认勾选使用）。
 */
export function evaluatePlannotateRow(
  row: PlannotateRow,
  sequence: string,
  topology: Topology,
): PlannotateRowCheck {
  const seq = sequence.toUpperCase();
  if (row.start >= seq.length) {
    return { status: 'outside', exact: false, kind: 'unknown', difference: null };
  }
  if (row.end > seq.length && topology !== 'circular') {
    return { status: 'outside', exact: false, kind: 'unknown', difference: null };
  }
  const target = cleanSequence(row.sequence);
  if (target === '') {
    return { status: 'ok', exact: false, kind: 'unknown', difference: null };
  }

  const directEnd = Math.min(row.end, seq.length);
  let expected = seq.slice(row.start, directEnd);
  if (row.end > seq.length) {
    expected += seq.slice(0, row.end - seq.length);
  }

  // 含氨基酸特有字母（或非 DNA 字母）时按蛋白处理
  if (AMINO_ONLY.test(target) || (!DNA_ALPHABET.test(target) && /^[A-Z*]+$/.test(target))) {
    const difference = bestProteinDifference(target, expected);
    if (difference === null) {
      return { status: 'ok', exact: false, kind: 'protein', difference: null };
    }
    return {
      status: difference <= 0.05 ? 'ok' : 'mismatch',
      exact: difference === 0,
      kind: 'protein',
      difference,
    };
  }

  // DNA：含简并碱基等无法逐位核对的内容时只依赖坐标
  if (!DNA_ALPHABET.test(target)) {
    return { status: 'ok', exact: false, kind: 'unknown', difference: null };
  }

  const dnaTarget = target.replace(/U/g, 'T');
  const rc = reverseComplement(expected);
  if (dnaTarget === expected || dnaTarget === rc) {
    return { status: 'ok', exact: true, kind: 'dna', difference: 0 };
  }
  if (dnaTarget.length === expected.length) {
    const difference = Math.min(mismatchRatio(expected, dnaTarget), mismatchRatio(rc, dnaTarget));
    return {
      status: difference <= 0.05 ? 'ok' : 'mismatch',
      exact: false,
      kind: 'dna',
      difference,
    };
  }
  if (Math.min(dnaTarget.length, expected.length) < 16) {
    return { status: 'ok', exact: false, kind: 'dna', difference: null };
  }
  const ratio = Math.max(
    sharedKmerRatio(dnaTarget, expected, 8),
    sharedKmerRatio(dnaTarget, rc, 8),
  );
  return {
    status: ratio >= 0.95 ? 'ok' : 'mismatch',
    exact: false,
    kind: 'dna',
    difference: 1 - ratio,
  };
}

/** 兼容旧调用：只返回导入状态 */
export function checkPlannotateRow(
  row: PlannotateRow,
  sequence: string,
  topology: Topology,
): PlannotateRowStatus {
  return evaluatePlannotateRow(row, sequence, topology).status;
}

/** 默认勾选条件：序列 100% 一致，且 percent identity / percent match length 均为 100% */
export function isPlannotateRowPerfect(row: PlannotateRow, check: PlannotateRowCheck): boolean {
  return (
    check.exact &&
    (row.identity === null || row.identity >= 100) &&
    (row.coverage === null || row.coverage >= 100)
  );
}

/** 是否已有同名且高度重叠的注释（避免重复导入） */
export function isDuplicateOfExisting(
  row: PlannotateRow,
  features: ReadonlyArray<{ name: string; start: number; end: number }>,
): boolean {
  const name = row.name.trim().toLowerCase();
  return features.some((feature) => {
    if (feature.name.trim().toLowerCase() !== name) {
      return false;
    }
    const overlap = Math.min(row.end, feature.end) - Math.max(row.start, feature.start);
    if (overlap <= 0) {
      return false;
    }
    const shorter = Math.min(row.end - row.start, feature.end - feature.start);
    return shorter > 0 && overlap / shorter >= 0.5;
  });
}

/** 生成注释说明（描述 + 来源 / 一致性指标） */
export function plannotateRowNote(row: PlannotateRow): string {
  const parts: string[] = [];
  if (row.description !== '') {
    parts.push(row.description);
  }
  const metrics = [
    row.database,
    row.identity === null ? '' : `${Number(row.identity.toFixed(2))}% identity`,
    row.coverage === null ? '' : `${Number(row.coverage.toFixed(2))}% match length`,
  ].filter((item) => item !== '');
  if (metrics.length > 0) {
    parts.push(`pLannotate: ${metrics.join(' · ')}`);
  }
  return parts.join(' — ').slice(0, 300);
}

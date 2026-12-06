/**
 * 命名、扩展名、MIME、去重、导出文件名（ARCHITECTURE §8.2 D6 / F-04）。
 *
 * 注意：`createDocSkeleton` 也放在这里，因为它与「命名 + docId 生成」是同一关注点，
 * 且放在 detect.ts 会让 detect ↔ 解析器形成循环依赖。
 */
import type { DocId, FileFormat, SequenceDoc, SourceInfo, Topology } from '../types';
import { fnv1aOfString } from '../core/seq';

/** 支持的扩展名（UI 提示与 <input accept> 共用） */
export const SUPPORTED_EXTENSIONS: readonly string[] = Object.freeze([
  '.gb',
  '.gbk',
  '.gbff',
  '.genbank',
  '.fa',
  '.fasta',
  '.fna',
  '.fas',
  '.dna',
]);

/** 取扩展名（小写、不含点）；无扩展名返回 '' */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot + 1).toLowerCase();
}

/** 取不含扩展名的主干名 */
export function baseNameOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return name;
  }
  return name.slice(0, dot);
}

/** 扩展名 → 格式 */
export function formatFromExtension(ext: string): FileFormat | null {
  switch (ext.toLowerCase()) {
    case 'gb':
    case 'gbk':
    case 'gbff':
    case 'genbank':
      return 'genbank';
    case 'fa':
    case 'fasta':
    case 'fna':
    case 'fas':
      return 'fasta';
    case 'dna':
      return 'snapgene-dna';
    default:
      return null;
  }
}

/** 格式 → 默认扩展名 */
export function extensionForFormat(format: FileFormat): string {
  switch (format) {
    case 'genbank':
      return 'gb';
    case 'fasta':
      return 'fa';
    case 'snapgene-dna':
      return 'dna';
    default:
      return 'txt';
  }
}

/** 格式 → MIME */
export function mimeForFormat(format: FileFormat): string {
  switch (format) {
    case 'genbank':
      return 'chemical/seq-na-genbank';
    case 'fasta':
      return 'chemical/seq-na-fasta';
    case 'snapgene-dna':
      return 'application/x-snapgene-dna';
    default:
      return 'text/plain';
  }
}

/**
 * 去重命名：'pEGFP-N1.gb' 冲突 → 'pEGFP-N1(2).gb' → 'pEGFP-N1(3).gb'。
 * 同名不同扩展名视为不同文件，不冲突。
 */
export function dedupeName(desired: string, existing: readonly string[]): string {
  const taken = new Set(existing);
  if (!taken.has(desired)) {
    return desired;
  }
  const ext = extensionOf(desired);
  const base = baseNameOf(desired);
  const suffix = ext.length > 0 ? `.${ext}` : '';
  // 若基础名本身已带 (n)，从 n+1 开始递增，避免产生 'a(2)(2).gb'
  const m = /^(.*)\((\d+)\)$/.exec(base);
  const stem = m !== null ? m[1] : base;
  let n = m !== null ? Number.parseInt(m[2], 10) + 1 : 2;
  let candidate = `${stem}(${n})${suffix}`;
  while (taken.has(candidate)) {
    n += 1;
    candidate = `${stem}(${n})${suffix}`;
  }
  return candidate;
}

/**
 * 导出文件名（D6：导出永不覆盖）。
 * 'pEGFP-N1.gb' → 'pEGFP-N1_edited.gb'；再冲突 → 'pEGFP-N1_edited(2).gb'
 */
export function exportFileName(
  doc: Pick<SequenceDoc, 'name'>,
  format: FileFormat,
  existing: readonly string[] = [],
): string {
  const ext = extensionForFormat(format);
  const desired = `${baseNameOf(doc.name)}_edited.${ext}`;
  return dedupeName(desired, existing);
}

/** docId 生成（crypto.randomUUID 在 WebView/Node 均可用；退化路径保证唯一性） */
export function generateDocId(): DocId {
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj !== undefined && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 通用 id（特征/引物） */
export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 解析规则版本（写入 SequenceDoc.parseRevision）。
 * 每次修正解析坐标/注释逻辑时 +1：旧文档在打开时会自动从原始字节重新解析，
 * 用户无需删除文件再重新导入。
 * v2（1.5.9）：GenBank / SnapGene 环状跨原点区间（a > b）解析修复。
 * v3（2.0.9）：序列导入保留原始大小写，旧文档从原始字节恢复大小写。
 */
export const PARSE_REVISION = 3;

export interface CreateDocInput {
  id?: DocId;
  name: string;
  sequence: string;
  topology: Topology;
  source: SourceInfo;
}

/** 建立文档骨架（features/primers 由解析器填充） */
export function createDocSkeleton(input: CreateDocInput): SequenceDoc {
  const id = input.id ?? generateDocId();
  const now = Date.now();
  return {
    id,
    name: input.name,
    sequence: input.sequence,
    seqLength: input.sequence.length,
    topology: input.topology,
    features: [],
    primers: [],
    notes: {},
    source: { ...input.source, blobKey: `${id}:${input.source.format}` },
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    dirty: false,
    schemaVersion: 1,
    parseRevision: PARSE_REVISION,
  };
}

/** 由原始文本/字节构造 SourceInfo */
export function createSourceInfo(
  fileName: string,
  format: FileFormat,
  byteSize: number,
  text: string,
): SourceInfo {
  return {
    format,
    fileName,
    mime: mimeForFormat(format),
    importedAt: Date.now(),
    blobKey: '',
    byteSize,
    fnv1a: fnv1aOfString(text),
  };
}

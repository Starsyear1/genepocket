/**
 * 格式嗅探与统一解析入口（ARCHITECTURE §8.1）。
 * `parseFile` 是 UI 唯一需要调用的解析函数：任何失败都返回 ParsedFile('error')。
 */
import type { FileFormat, ParsedFile } from '../types';
import { parseFasta } from './fasta';
import { parseGenBank } from './genbank';
import { extensionOf, formatFromExtension } from './naming';
import { parseSnapgeneDna } from './snapgene';

export type { ParsedFile };
export type { ParseErrorCode } from '../types';

/** 超过这个体积直接拒绝（R3 大文件风险的上限保护） */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** 嗅探窗口 */
const HEAD_BYTES = 1024;

function asciiOf(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  const limit = Math.min(end, bytes.length);
  for (let i = start; i < limit; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * 嗅探顺序：魔数优先（扩展名可能被微信改成 .dat）→ 首字符 → 首行关键字 → 扩展名兜底。
 * 返回 null = 不支持。
 */
export function detectFormat(fileName: string, head: Uint8Array): FileFormat | null {
  // 真实 .dna 的头 5 字节是 `09 <u32 len>`，'SnapGene' 不在固定偏移上，
  // 因此在前 16 字节内做一次子串搜索（比写死偏移更稳，也兼容版本差异）。
  if (head.length > 0 && head[0] === 0x09) {
    const probe = asciiOf(head, 0, Math.min(16, head.length));
    if (probe.includes('SnapGene')) {
      return 'snapgene-dna';
    }
  }
  const text = asciiOf(head, 0, Math.min(HEAD_BYTES, head.length));
  const trimmed = text.replace(/^\s+/, '');
  if (trimmed.startsWith('>')) {
    return 'fasta';
  }
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.startsWith('LOCUS') || firstLine.startsWith('ID   ')) {
    return 'genbank';
  }
  const byExt = formatFromExtension(extensionOf(fileName));
  return byExt;
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * 统一解析入口。永不 throw。
 * @param preset 已知格式（如「恢复原始文件」时来自 doc.source.format）；
 *               嗅探失败时兜底使用，嗅探成功时仍以嗅探结果为准。
 */
export function parseFile(fileName: string, bytes: Uint8Array, preset?: FileFormat): ParsedFile {
  if (bytes.length === 0) {
    return { kind: 'error', code: 'empty', detail: 'zero byte file' };
  }
  if (bytes.length > MAX_FILE_BYTES) {
    return { kind: 'error', code: 'toolarge', detail: `${bytes.length}` };
  }

  const sniffed = detectFormat(fileName, bytes.subarray(0, Math.min(HEAD_BYTES, bytes.length)));
  const format = sniffed ?? preset ?? null;
  if (format === null) {
    return { kind: 'error', code: 'unsupported', detail: extensionOf(fileName) };
  }

  try {
    if (format === 'snapgene-dna') {
      return parseSnapgeneDna(bytes, fileName);
    }
    const text = decodeText(bytes);
    if (text.trim().length === 0) {
      return { kind: 'error', code: 'empty', detail: 'blank text' };
    }
    if (format === 'fasta') {
      return parseFasta(text, fileName);
    }
    return parseGenBank(text, fileName);
  } catch (err) {
    // 任何解析异常都转成 i18n key，绝不把 err.message 直接抛给 UI
    console.error('[gp:io]', err);
    return { kind: 'error', code: 'corrupt', detail: err instanceof Error ? err.name : 'unknown' };
  }
}

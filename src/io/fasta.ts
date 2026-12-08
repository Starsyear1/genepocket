/**
 * FASTA 解析与序列化（ARCHITECTURE §8.1 / §8.3）。
 * 单记录 → ParsedFile('doc')；多记录 → ParsedFile('fasta-multi')（D7）。
 */
import type { ParsedFile, SequenceDoc } from '../types';
import { sanitizeSequence } from '../core/seq';
import { createDocSkeleton, createSourceInfo } from './naming';

export interface FastaRecordRaw {
  name: string;
  description: string;
  sequence: string;
}

/** 解析成原始记录数组（供多记录选择器复用） */
export function parseFastaRecords(text: string): FastaRecordRaw[] {
  const records: FastaRecordRaw[] = [];
  let currentName: string | null = null;
  let currentDesc = '';
  let buffer: string[] = [];

  const flush = (): void => {
    if (currentName === null) {
      return;
    }
    const sequence = sanitizeSequence(buffer.join(''));
    records.push({ name: currentName, description: currentDesc, sequence });
    buffer = [];
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('>')) {
      flush();
      const header = line.slice(1).trim();
      const spaceIdx = header.search(/\s/);
      if (spaceIdx < 0) {
        currentName = header;
        currentDesc = '';
      } else {
        currentName = header.slice(0, spaceIdx);
        currentDesc = header.slice(spaceIdx + 1).trim();
      }
      continue;
    }
    if (line.length === 0) {
      continue;
    }
    // 行内数字/空格由 sanitizeSequence 统一清洗
    buffer.push(line);
  }
  flush();
  return records.filter((r) => r.sequence.length > 0);
}

/** 解析 FASTA */
export function parseFasta(text: string, fileName: string): ParsedFile {
  const records = parseFastaRecords(text);
  if (records.length === 0) {
    return { kind: 'error', code: 'empty', detail: 'no fasta record' };
  }
  if (records.length > 1) {
    return {
      kind: 'fasta-multi',
      records: records.map((r) => ({ name: r.name, sequence: r.sequence, len: r.sequence.length })),
      fileName,
      warnings: [],
    };
  }
  const [record] = records;
  const doc: SequenceDoc = createDocSkeleton({
    name: fileName,
    sequence: record.sequence,
    topology: 'linear',
    source: createSourceInfo(fileName, 'fasta', new TextEncoder().encode(text).length, text),
  });
  doc.notes = {
    description: record.description.length > 0 ? record.description : record.name,
  };
  return { kind: 'doc', doc, warnings: [] };
}

/** 序列化 FASTA（换行宽度由用户设置；0 = 不换行） */
export function serializeFasta(doc: SequenceDoc, opts: { lineWidth: number }): string {
  const raw = Math.round(opts.lineWidth);
  const width = raw <= 0 ? 0 : Math.max(10, Math.min(200, raw));
  const header = `>${doc.name.replace(/\s+/g, '_')}`;
  const lines: string[] = [header];
  const seq = doc.sequence;
  if (width === 0) {
    lines.push(seq);
  } else {
    for (let i = 0; i < seq.length; i += width) {
      lines.push(seq.slice(i, i + width));
    }
  }
  return `${lines.join('\n')}\n`;
}

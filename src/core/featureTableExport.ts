/**
 * 标注表导出（Excel / FASTA）。
 *
 * Excel 列出序号、名称、类型、位置、方向、长度、序列与备注；
 * FASTA 每条标注一条记录，换行宽度由用户设置决定。
 */
import * as XLSX from 'xlsx';

import { sliceRange } from './coords';
import type { Feature, SequenceDoc } from '../types';

function wrap(sequence: string, width: number): string {
  const raw = Math.round(width);
  if (raw <= 0) {
    return sequence;
  }
  const lineWidth = Math.max(10, Math.min(200, raw));
  const lines: string[] = [];
  for (let i = 0; i < sequence.length; i += lineWidth) {
    lines.push(sequence.slice(i, i + lineWidth));
  }
  return lines.join('\n');
}

function featureSequence(doc: SequenceDoc, feature: Feature): string {
  return sliceRange(
    doc.sequence,
    { start: feature.start, end: feature.end },
    doc.topology,
  );
}

/** 标注表 → xlsx 字节 */
export function buildFeatureTableXlsx(
  doc: SequenceDoc,
  features: readonly Feature[],
): Uint8Array {
  const rows: Array<Array<string | number>> = [
    ['序号', '名称', '类型', '起点', '终点', '方向', '长度', '序列', '备注'],
  ];
  features.forEach((feature, index) => {
    rows.push([
      index + 1,
      feature.name,
      feature.type,
      feature.start + 1,
      feature.end,
      feature.strand === -1 ? '反向' : feature.strand === 1 ? '正向' : '无方向',
      feature.end - feature.start,
      featureSequence(doc, feature),
      feature.note ?? '',
    ]);
  });
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 6 },
    { wch: 26 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 8 },
    { wch: 8 },
    { wch: 60 },
    { wch: 24 },
  ];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'annotations');
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }));
}

/** 标注表 → FASTA 文本 */
export function buildFeatureTableFasta(
  doc: SequenceDoc,
  features: readonly Feature[],
  lineWidth: number,
): string {
  const blocks: string[] = [];
  for (const feature of features) {
    const name = feature.name.trim().replace(/\s+/g, '_') || 'feature';
    const strand = feature.strand === -1 ? '-' : feature.strand === 1 ? '+' : '.';
    const header = `>${name} ${feature.start + 1}-${feature.end}(${strand}) ${feature.type}`;
    blocks.push(`${header}\n${wrap(featureSequence(doc, feature), lineWidth)}`);
  }
  return blocks.length === 0 ? '' : `${blocks.join('\n')}\n`;
}

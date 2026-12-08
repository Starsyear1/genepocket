/**
 * 自动注释标签库的 Excel / FASTA 导出。
 *
 * 导出的是当前标签管理列表中的全部条目（内置覆盖后的值 + 自定义），
 * 与自动注释扫描使用的字段一致。
 */
import * as XLSX from 'xlsx';

import { featureLibCategoryMeta, type FeatureLibCategory } from '../data/featureLibrary';
import { getLanguage } from '../i18n';
import type { FeatureType } from '../types';

export interface FeatureLibraryExportEntry {
  name: string;
  type: FeatureType;
  category: FeatureLibCategory;
  sequence: string;
  extendToOrf?: boolean;
  note?: string;
  builtin: boolean;
  enabled?: boolean;
}

/** Excel：序号 / 名称 / 类型 / 分类 / 检索序列 / 长度 / ORF / 来源 / 启用 / 备注 */
export function buildFeatureLibraryXlsx(
  entries: readonly FeatureLibraryExportEntry[],
): Uint8Array {
  const en = getLanguage() === 'en';
  const header = en
    ? ['No.', 'Name', 'Type', 'Category', 'Search sequence', 'Length', 'Extend ORF', 'Source', 'Enabled', 'Note']
    : ['序号', '标签名称', '类型', '分类', '检索序列', '序列长度', '扩展ORF', '来源', '启用', '备注'];
  const body = entries.map((entry, index) => {
    const meta = featureLibCategoryMeta(entry.category);
    return [
      index + 1,
      entry.name,
      entry.type,
      en ? meta.en : meta.zh,
      entry.sequence,
      entry.sequence.length,
      en ? (entry.extendToOrf === true ? 'Yes' : 'No') : (entry.extendToOrf === true ? '是' : '否'),
      en ? (entry.builtin ? 'Built-in' : 'Custom') : (entry.builtin ? '内置' : '自定义'),
      en ? (entry.enabled === false ? 'No' : 'Yes') : (entry.enabled === false ? '否' : '是'),
      entry.note ?? '',
    ];
  });
  const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
  sheet['!cols'] = [
    { wch: 6 },
    { wch: 30 },
    { wch: 12 },
    { wch: 14 },
    { wch: 60 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 8 },
    { wch: 40 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Feature library');
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

/** FASTA：只导出名称和检索序列 */
export function buildFeatureLibraryFasta(
  entries: readonly FeatureLibraryExportEntry[],
  lineWidth = 60,
): string {
  const raw = Math.round(lineWidth);
  const width = raw <= 0 ? 0 : Math.max(10, Math.min(200, raw));
  const lines: string[] = [];
  for (const entry of entries) {
    lines.push(`>${entry.name}`);
    if (width === 0) {
      lines.push(entry.sequence);
      continue;
    }
    for (let i = 0; i < entry.sequence.length; i += width) {
      lines.push(entry.sequence.slice(i, i + width));
    }
  }
  return `${lines.join('\n')}\n`;
}

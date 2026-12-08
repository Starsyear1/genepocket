import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';

import {
  buildFeatureLibraryFasta,
  buildFeatureLibraryXlsx,
  type FeatureLibraryExportEntry,
} from '../core/featureLibraryExcel';

const entries: FeatureLibraryExportEntry[] = [
  {
    name: '10xHis',
    type: 'tag',
    category: 'tag',
    sequence: 'CACCATCACCATCACCATCACCATCACCAT',
    builtin: true,
    enabled: true,
  },
  {
    name: 'KanR',
    type: 'resistance',
    category: 'resistance',
    sequence: 'ATGAAACGCATTAGCACCACCATTACCACCACCATCACCATTACCACAGGTAACGGTGCGGGCTGA',
    extendToOrf: true,
    note: 'kanamycin resistance',
    builtin: false,
    enabled: false,
  },
];

describe('自动注释标签库导出', () => {
  it('Excel 包含名称 / 类型 / 分类 / 序列 / 来源 / 启用列', () => {
    const bytes = buildFeatureLibraryXlsx(entries);
    const book = XLSX.read(bytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
      header: 1,
    }) as unknown[][];
    expect(rows[0]).toEqual([
      '序号',
      '标签名称',
      '类型',
      '分类',
      '检索序列',
      '序列长度',
      '扩展ORF',
      '来源',
      '启用',
      '备注',
    ]);
    expect(rows[1].slice(0, 4)).toEqual([1, '10xHis', 'tag', '标签蛋白']);
    expect(rows[1][7]).toBe('内置');
    expect(rows[2].slice(0, 4)).toEqual([2, 'KanR', 'resistance', '抗性基因']);
    expect(rows[2][6]).toBe('是');
    expect(rows[2][7]).toBe('自定义');
    expect(rows[2][8]).toBe('否');
  });

  it('FASTA 按换行宽度输出名称与序列', () => {
    const text = buildFeatureLibraryFasta(entries, 10);
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('>10xHis');
    expect(lines[1]).toHaveLength(10);
    expect(lines).toContain('>KanR');
    expect(text.replace(/\n/g, '')).toContain(entries[0].sequence);
    expect(text.replace(/\n/g, '')).toContain(entries[1].sequence);
  });
});

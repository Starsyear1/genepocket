import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';

import { buildFeatureTableFasta, buildFeatureTableXlsx } from '../core/featureTableExport';
import { createDocSkeleton, createSourceInfo } from '../io/naming';
import type { Feature, SequenceDoc } from '../types';

function makeDoc(): SequenceDoc {
  const sequence = 'ATGCGTACGTAGCTAGCTAGCATCGATCGATCGTAGCTAGCTA';
  const source = createSourceInfo('export-test.gb', 'genbank', 10, sequence);
  return createDocSkeleton({
    id: 'doc-export',
    name: 'export-test.gb',
    sequence,
    topology: 'linear',
    source,
  });
}

const features: Feature[] = [
  {
    id: 'f1',
    name: 'Test gene',
    type: 'cds',
    start: 0,
    end: 21,
    strand: 1,
    color: '#123456',
    colorSource: 'user',
    note: 'note',
    qualifiers: {},
    fromFile: false,
  },
  {
    id: 'f2',
    name: 'Reverse tag',
    type: 'tag',
    start: 21,
    end: 33,
    strand: -1,
    color: '#654321',
    colorSource: 'user',
    qualifiers: {},
    fromFile: false,
  },
];

describe('标注表导出', () => {
  it('FASTA 按用户换行宽度输出并保留位置', () => {
    const text = buildFeatureTableFasta(makeDoc(), features, 10);
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('>Test_gene 1-21(+) cds');
    expect(lines[1]).toHaveLength(10);
    expect(lines[2]).toHaveLength(10);
    expect(lines[3]).toHaveLength(1);
    expect(lines).toContain('>Reverse_tag 22-33(-) tag');
  });

  it('Excel 包含序号/名称/位置/方向/序列列', () => {
    const bytes = buildFeatureTableXlsx(makeDoc(), features);
    const book = XLSX.read(bytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }) as unknown[][];
    expect(rows[0]).toEqual([
      '序号',
      '名称',
      '类型',
      '起点',
      '终点',
      '方向',
      '长度',
      '序列',
      '备注',
    ]);
    expect(rows[1].slice(0, 7)).toEqual([1, 'Test gene', 'cds', 1, 21, '正向', 21]);
    expect(rows[1][7]).toBe('ATGCGTACGTAGCTAGCTAGC');
    expect(rows[2].slice(3, 6)).toEqual([22, 33, '反向']);
  });
});

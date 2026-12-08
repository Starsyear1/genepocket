import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { BUILTIN_FEATURE_LIBRARY } from '../data/featureLibrary';
import { PUBLIC_FEATURE_LIBRARY_ROWS } from '../data/featureLibraryPublic';

const IUPAC = /^[ACGTURYSWKMBDHVNacgturyswkmbdhvn]+$/;

const VALID_TYPES = new Set([
  'promoter',
  'cds',
  'terminator',
  'ori',
  'resistance',
  'tag',
  'primer_bind',
  'rbs',
  'polyA',
  'ltr',
  'misc',
  'other',
]);

const VALID_CATEGORIES = new Set([
  'resistance',
  'tag',
  'ori',
  'promoter',
  'terminator',
  'operon',
  'recombination',
  'reporter',
  'polyA',
  'primer',
  'crispr',
  'other',
]);

const seqKey = (sequence: string): string => sequence.toUpperCase().replace(/U/g, 'T');

describe('公共特征库（序列一致性）', () => {
  it('每行结构合法、ID 唯一、序列按去重键唯一', () => {
    const ids = new Set<string>();
    const sequences = new Set<string>();
    for (const row of PUBLIC_FEATURE_LIBRARY_ROWS) {
      const [id, name, type, category, , sequence] = row;
      expect(id).toMatch(/^pub-[0-9a-f]{8}$/);
      expect(ids.has(id)).toBe(false);
      ids.add(id);
      expect(name.trim()).not.toBe('');
      expect(VALID_TYPES.has(type)).toBe(true);
      expect(VALID_CATEGORIES.has(category)).toBe(true);
      expect(sequence).toMatch(IUPAC);
      expect(sequence.length).toBeGreaterThanOrEqual(6);
      const key = seqKey(sequence);
      expect(sequences.has(key)).toBe(false);
      sequences.add(key);
    }
    expect(PUBLIC_FEATURE_LIBRARY_ROWS).toHaveLength(1277);
  });

  it('序列指纹未变（防止意外编辑数据文件）', () => {
    const digest = createHash('sha256')
      .update(
        PUBLIC_FEATURE_LIBRARY_ROWS.map((row) => seqKey(row[5]))
          .sort()
          .join('\n'),
      )
      .digest('hex');
    expect(digest).toBe('24781bfb596f7842f96067759e9b7b7b8c28b8b77bcfeb110e93876f0e3cb23e');
  });

  it('合并后旧条目全部保留、全库序列唯一', () => {
    const base = BUILTIN_FEATURE_LIBRARY.filter((entry) => !entry.id.startsWith('pub-'));
    const pub = BUILTIN_FEATURE_LIBRARY.filter((entry) => entry.id.startsWith('pub-'));
    // 106 条旧内置标签一条不少，且不被公共库覆盖
    expect(base).toHaveLength(106);
    expect(pub).toHaveLength(1277);
    expect(BUILTIN_FEATURE_LIBRARY).toHaveLength(1383);

    const sequences = new Set<string>();
    for (const entry of BUILTIN_FEATURE_LIBRARY) {
      const key = seqKey(entry.sequence);
      expect(sequences.has(key)).toBe(false);
      sequences.add(key);
    }
  });

  it('关键序列与导出库逐字一致（含多段 feature 拼接）', () => {
    const byName = (name: string) => BUILTIN_FEATURE_LIBRARY.find((entry) => entry.name === name);
    expect(byName('10xHis')?.sequence).toBe('CACCATCACCATCACCATCACCATCACCAT');
    expect(byName('2xFLAG')?.sequence).toBe(
      'GATTACAAGGATGATGATGATAAGGATTACAAGGATGATGATGATAAG',
    );
    // KillerRed 在 .dna 中是多段 feature，导入后应按段拼接成完整 720 bp CDS
    expect(byName('KillerRed')?.sequence).toHaveLength(720);
    expect(byName('KillerRed')?.sequence.startsWith('ATGGGTTCAG')).toBe(true);
    // IFP1.4 的 .dna 序列含一个小写碱基，导入库保留原始大小写
    expect(byName('IFP1.4')?.sequence).toContain('a');
  });
});

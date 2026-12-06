/**
 * 密码子使用频率表：核心算法与 CSV 导出单测。
 * 所有 doc 均由代码确定性构造，不依赖外部文件。
 */
import { describe, expect, it } from 'vitest';

import { buildFeatureCodonMap, computeCodonUsage, codonUsageToCsv } from '../core/codonUsage';
import type { Feature, SequenceDoc, Topology } from '../types';

function makeDoc(sequence: string, features: Feature[], topology: Topology = 'linear'): SequenceDoc {
  return {
    id: 'doc-codon-test',
    name: 'test.dna',
    sequence,
    seqLength: sequence.length,
    topology,
    features,
    primers: [],
    notes: {},
    source: {
      format: 'fasta',
      fileName: 'test.fa',
      mime: 'text/plain',
      importedAt: 0,
      blobKey: 'doc-codon-test:fasta',
      byteSize: sequence.length,
      fnv1a: '00000000',
    },
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: 0,
    dirty: false,
    schemaVersion: 1,
  };
}

function feature(input: Partial<Feature> & { start: number; end: number }): Feature {
  return {
    id: `f-${input.start}-${input.end}-${input.name ?? 'x'}`,
    name: 'CDS',
    type: 'cds',
    strand: 1,
    color: '#000000',
    colorSource: 'default',
    qualifiers: {},
    fromFile: false,
    ...input,
  };
}

function countOf(result: ReturnType<typeof computeCodonUsage>, codon: string): number {
  return result.rows.find((r) => r.codon === codon)?.count ?? 0;
}

describe('buildFeatureCodonMap — 序列视图翻译', () => {
  it('负链 CDS 逐碱基取互补后翻译，不会得到反向氨基酸', () => {
    // 负链 6..18 的编码序列 = revcomp(CCCGGGTTTCAT) = ATG AAA CCC GGG
    const doc = makeDoc('NNNNNNCCCGGGTTTCATNNNNNN', [
      feature({ start: 6, end: 18, strand: -1 }),
    ]);
    const map = buildFeatureCodonMap(doc);
    // 负链读框顺序：基因组 17,16,15 → ATG；14,13,12 → AAA；11,10,9 → CCC；8,7,6 → GGG
    expect(map.get(15)).toBe('M');
    expect(map.get(12)).toBe('K');
    expect(map.get(9)).toBe('P');
    expect(map.get(6)).toBe('G');
  });
});

describe('computeCodonUsage — 已知序列', () => {
  it('从 CDS 自身起点按 3bp 读框，计数正确且终止密码子参与统计', () => {
    // CCC | ATG AAA TAA | GGG  → 只有中间 9bp 是 CDS
    const doc = makeDoc('CCCATGAAATAAGGG', [feature({ start: 3, end: 12 })]);
    const result = computeCodonUsage(doc);

    expect(result.cdsCount).toBe(1);
    expect(result.totalCodons).toBe(3);
    expect(countOf(result, 'ATG')).toBe(1);
    expect(countOf(result, 'AAA')).toBe(1);
    expect(countOf(result, 'TAA')).toBe(1); // 终止密码子
    expect(result.rows.find((r) => r.codon === 'TAA')?.aaCn).toBe('终止密码子(Stop)');
    expect(result.rows.find((r) => r.codon === 'TAA')?.rscu).toBeNull();
    expect(result.gcPct).toBeCloseTo(11.11, 1); // 9bp 里只有 1 个 G
  });

  it('featureIds 只统计手动勾选的 CDS', () => {
    const first = feature({ start: 0, end: 6, name: 'A' });
    const second = feature({ start: 6, end: 12, name: 'B' });
    const doc = makeDoc('ATGAAACCCGGG', [first, second]);
    const result = computeCodonUsage(doc, { featureIds: [first.id] });

    expect(result.cdsCount).toBe(1);
    expect(result.totalCodons).toBe(2);
    expect(countOf(result, 'ATG')).toBe(1);
    expect(countOf(result, 'AAA')).toBe(1);
    expect(countOf(result, 'CCC')).toBe(0);
    expect(countOf(result, 'GGG')).toBe(0);
  });

  it('频率% 合计约等于 100，且按频数降序', () => {
    const doc = makeDoc('ATGAAATAAATGCCC', [feature({ start: 0, end: 15 })]);
    const result = computeCodonUsage(doc);
    const sum = result.rows.reduce((acc, r) => acc + r.freqPct, 0);

    expect(result.totalCodons).toBe(5);
    expect(sum).toBeGreaterThan(99.9);
    expect(sum).toBeLessThan(100.1);
    for (let i = 1; i < result.rows.length; i += 1) {
      expect(result.rows[i - 1].count).toBeGreaterThanOrEqual(result.rows[i].count);
    }
    // ATG 出现 2 次 → 40.00%；唯一 Met 密码子家族 RSCU = 2*1/2 = 1
    expect(result.rows.find((r) => r.codon === 'ATG')?.freqPct).toBeCloseTo(40, 1);
    expect(result.rows.find((r) => r.codon === 'ATG')?.rscu).toBeCloseTo(1, 3);
  });
});

describe('computeCodonUsage — 链方向与注释类型', () => {
  it('负链 CDS 先 reverseComplement 再读框', () => {
    // 正链 [2,8) = ATGCCC；负链 = GGGCAT → GGG(Gly) + CAT(His)
    const doc = makeDoc('GGATGCCCTTT', [feature({ start: 2, end: 8, strand: -1 })]);
    const result = computeCodonUsage(doc);

    expect(result.totalCodons).toBe(2);
    expect(countOf(result, 'GGG')).toBe(1);
    expect(countOf(result, 'CAT')).toBe(1);
    expect(countOf(result, 'ATG')).toBe(0);
    expect(countOf(result, 'CCC')).toBe(0);
  });

  it('启动子 / 终止子 / misc 等非 CDS 区不参与统计', () => {
    const doc = makeDoc('ATGAAATAAATGCCC', [
      feature({ start: 0, end: 9, name: 'cdsA' }),
      feature({ start: 9, end: 15, type: 'promoter', name: 'prom' }),
      feature({ start: 9, end: 15, type: 'misc', name: 'misc' }),
      feature({ start: 9, end: 15, type: 'terminator', name: 'term' }),
    ]);
    const result = computeCodonUsage(doc);

    expect(result.cdsCount).toBe(1);
    expect(result.totalCodons).toBe(3);
    expect(countOf(result, 'ATG')).toBe(1); // 非 CDS 里的 ATG 未被重复计入
    expect(countOf(result, 'CCC')).toBe(0);
  });

  it('没有 CDS 注释时返回空结果，不偷偷统计整条序列', () => {
    const doc = makeDoc('ATGAAATAA', [feature({ start: 0, end: 9, type: 'promoter' })]);
    const result = computeCodonUsage(doc);

    expect(result.rows).toEqual([]);
    expect(result.totalCodons).toBe(0);
    expect(result.cdsCount).toBe(0);
    expect(result.cdsNames).toEqual([]);
  });

  it('join/order 分段按 segments 顺序拼接后再读框', () => {
    // 序列：TTT ATG AAA CCC GGG
    // segments [3,6)='ATG' + [9,12)='CCC' → 'ATGCCC' → ATG + CCC
    const doc = makeDoc('TTTATGAAACCCGGG', [
      feature({ start: 3, end: 12, segments: [{ start: 3, end: 6 }, { start: 9, end: 12 }] }),
    ]);
    const result = computeCodonUsage(doc);

    expect(result.totalCodons).toBe(2);
    expect(countOf(result, 'ATG')).toBe(1);
    expect(countOf(result, 'CCC')).toBe(1);
    expect(countOf(result, 'AAA')).toBe(0); // 段间未包含
    expect(countOf(result, 'TTT')).toBe(0);
  });
});

describe('computeCodonUsage — 过滤与边界', () => {
  it('translationOnly 仅统计含 /translation 的 CDS', () => {
    const doc = makeDoc('ATGAAATAAATGCCC', [
      feature({ start: 0, end: 9, name: 'withTranslation', qualifiers: { translation: 'MK' } }),
      feature({ start: 9, end: 15, name: 'noTranslation', qualifiers: {} }),
    ]);

    const all = computeCodonUsage(doc);
    expect(all.cdsCount).toBe(2);
    expect(all.totalCodons).toBe(5);

    const filtered = computeCodonUsage(doc, { translationOnly: true });
    expect(filtered.cdsCount).toBe(1);
    expect(filtered.cdsNames).toEqual(['withTranslation']);
    expect(filtered.totalCodons).toBe(3);
    expect(countOf(filtered, 'ATG')).toBe(1);
    expect(countOf(filtered, 'CCC')).toBe(0);
  });

  it('带 /translation 的 tag 也视为编码氨基酸的注释', () => {
    const doc = makeDoc('ATGAAATAA', [
      feature({ start: 0, end: 9, type: 'tag', name: 'tagged', qualifiers: { translation: 'MK' } }),
    ]);
    expect(computeCodonUsage(doc).cdsCount).toBe(1);
  });

  it('环状跨原点 CDS 正确环绕；含 N 的密码子计入 skipped', () => {
    // 环状 len=12；CDS [9,15) → seq[9..12]='AAN' + seq[0..3]='ATG'
    const doc = makeDoc('ATGCCCGGGAAN', [feature({ start: 9, end: 15 })], 'circular');
    const result = computeCodonUsage(doc);

    expect(result.totalCodons).toBe(1);
    expect(countOf(result, 'ATG')).toBe(1);
    expect(result.skipped).toBe(1);
  });
});

describe('codonUsageToCsv', () => {
  it('BOM 开头，表头列与参考一致，行数 = 表头 + 数据 + 汇总', () => {
    const doc = makeDoc('ATGAAATAA', [feature({ start: 0, end: 9 })]);
    const result = computeCodonUsage(doc);
    const csv = codonUsageToCsv(result, 'test.dna');

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('序号,密码子,氨基酸,频数,频率%,RSCU');
    expect(lines.length).toBe(result.rows.length + 2); // 表头 + 数据 + 汇总行
    // 数据行：序号、密码子、中文氨基酸、频数、2 位小数频率、RSCU/N/A
    expect(lines[1]).toMatch(/^1,[ACGT]{3},/);
    expect(csv).toContain('终止密码子(Stop)');
    expect(csv).toContain('N/A'); // Stop 的 RSCU
    expect(csv).toMatch(/,33\.33,/); // 频率 2 位小数
    expect(csv).toContain('汇总(test.dna)');
  });
});

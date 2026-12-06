/**
 * 2.0.9 碱基大小写保真：
 * - 导入 / 序列化保留原始大小写；
 * - 三态显示转换；
 * - 选区大小写转换只改碱基、不动坐标；
 * - 插入 / 替换按视图或原文大小写；
 * - 大小写保真的反向互补。
 */
import { describe, expect, it } from 'vitest';

import { applyCaseConversion } from '../../core/edits';
import { parseFasta } from '../../io/fasta';
import { parseGenBank, serializeGenBank } from '../../io/genbank';
import {
  applyBaseCaseMode,
  applyEditCase,
  reverseComplementKeepCase,
} from '../../core/seq';
import type { SequenceDoc } from '../../types';

function tinyGenBank(seq: string): string {
  return [
    'LOCUS       test                     8 bp    DNA     linear   SYN 01-JAN-2024',
    'FEATURES             Location/Qualifiers',
    '     misc_feature    1..4',
    '                     /label="first"',
    'ORIGIN',
    `        1 ${seq}`,
    '//',
    '',
  ].join('\n');
}

function asDoc(parsed: ReturnType<typeof parseGenBank>): SequenceDoc {
  expect(parsed.kind).toBe('doc');
  if (parsed.kind !== 'doc') {
    throw new Error('not a doc');
  }
  return parsed.doc;
}

describe('碱基大小写保真', () => {
  it('GenBank 导入保留 ORIGIN 原始大小写', () => {
    const doc = asDoc(parseGenBank(tinyGenBank('acgtACGT'), 'x.gb'));
    expect(doc.sequence).toBe('acgtACGT');
    expect(doc.seqLength).toBe(8);
  });

  it('FASTA 导入保留原始大小写', () => {
    const parsed = parseFasta('>x\nacgtACGT\n', 'x.fa');
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      expect(parsed.doc.sequence).toBe('acgtACGT');
    }
  });

  it('GenBank 序列化按 doc.sequence 原样写入 ORIGIN', () => {
    const doc = asDoc(parseGenBank(tinyGenBank('acgtACGT'), 'x.gb'));
    const text = serializeGenBank(doc, { lineWidth: 60 });
    expect(text).toContain('acgtACGT');
    expect(text).not.toContain('ACGTACGT');
  });

  it('三态转换：upper / lower / original', () => {
    expect(applyBaseCaseMode('acgtACGT', 'upper')).toBe('ACGTACGT');
    expect(applyBaseCaseMode('acgtACGT', 'lower')).toBe('acgtacgt');
    expect(applyBaseCaseMode('acgtACGT', 'original')).toBe('acgtACGT');
  });

  it('反向互补保留原始大小写', () => {
    expect(reverseComplementKeepCase('acgtACGT')).toBe('ACGTacgt');
    expect(reverseComplementKeepCase('AAAA')).toBe('TTTT');
  });

  it('插入 / 替换按视图大小写；original 跟随邻近碱基', () => {
    expect(applyEditCase('acgtACGT', 2, 'ACGT', 'upper')).toBe('ACGT');
    expect(applyEditCase('acgtACGT', 2, 'ACGT', 'lower')).toBe('acgt');
    expect(applyEditCase('acgtACGT', 2, 'ACGT', 'original')).toBe('acgt');
    expect(applyEditCase('acgtACGT', 6, 'ACGT', 'original')).toBe('ACGT');
  });

  it('选区大小写转换只改选中碱基，长度与标注坐标不变', () => {
    const doc = asDoc(parseGenBank(tinyGenBank('acgtACGT'), 'x.gb'));
    const patch = applyCaseConversion(doc, { start: 1, end: 5 }, 'upper');
    expect(patch.seqStart).toBe(0);
    expect(patch.seqDeleteCount).toBe(doc.seqLength);
    expect(patch.seqInsert).toBe('aCGTACGT');
    expect(patch.features).toEqual(doc.features);
    expect(patch.primers).toEqual(doc.primers);
    expect(patch.label).toBe('history.case.upper');
  });

  it('环状跨原点选区按取模转换，不重排序列', () => {
    const doc = asDoc(parseGenBank(tinyGenBank('acgtACGT'), 'x.gb'));
    const circular: SequenceDoc = { ...doc, topology: 'circular' };
    const patch = applyCaseConversion(circular, { start: 6, end: 10 }, 'upper');
    // 下标 6、7、0、1 → g、t、a、c 变大写
    expect(patch.seqInsert).toBe('ACgtACGT');
    expect(patch.seqInsert.length).toBe(8);
  });
});

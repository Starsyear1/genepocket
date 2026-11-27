import { describe, expect, it } from 'vitest';

import { gcContent, hasHomopolymer, longestRun, reverseComplement, sanitizeSequence } from '../core/seq';
import {
  calculateTm,
  calculateTmDebug,
  calculateTmNaive,
  createTmPrefixIndex,
  DEFAULT_TM_OPTIONS,
  round1,
} from '../core/tm';

/**
 * 黄金值来自 SantaLucia 1998 + Owczarzy 2004（0.25 µM 引物 / 50 mM Na⁺ / 0 Mg²⁺）。
 * 应用默认参数后来改成 0.5 µM / 50 mM / 2 mM Mg²⁺ / 0.2 mM dNTP，
 * 这里固定用校准条件，保证黄金值对拍用的还是原始口径。
 *
 * 校准记录（§5.1 允许的三个口子之一：CT/4 口径）：
 *   全部 10 条都用 CT/4（自互补序列也不例外）。若给 GCGC×10 / ATAT×10 / ACGTACGT
 *   加「自互补 → ln(CT)」分支，会分别偏 +1.82 / +1.83 / +4.09 ℃，10 条只能命中 7 条。
 */
const CALIBRATION = { primerConc: 0.25, naConc: 50, mgConc: 0, dntpConc: 0 };
const GOLDEN: Array<[string, number]> = [
  ['GTAAAACGACGGCCAGT', 51.4],
  ['GCGCGCGCGCGCGCGCGCGC', 83.51],
  ['ATATATATATATATATATAT', 22.43],
  ['CACATGAAGCAGCACGACTT', 54.95],
  ['GTCGCCCTCGAACTTCACCT', 59.32],
  ['ACGTACGT', 16.74],
  ['AGCGGATAACAATTTCACACAGGAAACAGCTATGAC', 62.05],
  ['TAATACGACTCACTATAGGG', 45.7],
  ['ATTTAGGTGACACTATAG', 39.65],
  ['ATGCGTACGTAGCTAGCTAGC', 55.82],
];

describe('calculateTm 黄金值', () => {
  it.each(GOLDEN)('%s → %.2f ℃（容差 ±0.6）', (seq, expected) => {
    const tm = calculateTm(seq, CALIBRATION);
    expect(tm).not.toBeNull();
    expect(Math.abs((tm as number) - expected)).toBeLessThanOrEqual(0.6);
  });

  it('case-insensitive 输入', () => {
    expect(calculateTm('gtaaaacgacggccagt')).toBe(calculateTm('GTAAAACGACGGCCAGT'));
  });
});

describe('calculateTm 边界条件', () => {
  it('长度 < 8 → null', () => {
    expect(calculateTm('ACGTACG')).toBeNull();
    expect(calculateTm('')).toBeNull();
  });

  it('含 N / 简并碱基 → null（宁可不说，不给错数）', () => {
    expect(calculateTm('ACGTACGTNNNN')).toBeNull();
    expect(calculateTm('ACGTACGTRRRR')).toBeNull();
    expect(calculateTm('ACGTACGT----')).toBeNull();
  });

  it('calculateTmDebug 给出中间量', () => {
    const dbg = calculateTmDebug('GTAAAACGACGGCCAGT', CALIBRATION);
    expect(dbg.tm).toBe(51.4);
    expect(Number.isFinite(dbg.dh)).toBe(true);
    expect(Number.isFinite(dbg.ds)).toBe(true);
    expect(dbg.fGC).toBeCloseTo(9 / 17, 3);
    expect(Number.isFinite(dbg.saltTerm)).toBe(true);
  });

  it('引物浓度升高 → Tm 升高', () => {
    const low = calculateTm('GTAAAACGACGGCCAGT', { ...DEFAULT_TM_OPTIONS, primerConc: 0.05 });
    const high = calculateTm('GTAAAACGACGGCCAGT', { ...DEFAULT_TM_OPTIONS, primerConc: 5 });
    expect(high as number).toBeGreaterThan(low as number);
  });

  it('盐浓度升高 → Tm 升高', () => {
    const low = calculateTm('GTAAAACGACGGCCAGT', { ...DEFAULT_TM_OPTIONS, naConc: 10 });
    const high = calculateTm('GTAAAACGACGGCCAGT', { ...DEFAULT_TM_OPTIONS, naConc: 1000 });
    expect(high as number).toBeGreaterThan(low as number);
  });
});

describe('前缀和实现 vs 朴素实现（互测）', () => {
  const seq =
    'ATGCGTACGTAGCTAGCTAGCATCGATCGGGCCATTACAGGCATGCATGCATCGTAGCTAGCTAGCATCGATCGATCGATCGTAGCTAGCTA';

  it('逐窗口差 < 0.01 ℃', () => {
    const index = createTmPrefixIndex(seq, DEFAULT_TM_OPTIONS);
    for (let start = 0; start + 8 <= seq.length; start += 1) {
      for (let len = 8; len <= 40 && start + len <= seq.length; len += 1) {
        const naive = calculateTmNaive(seq.slice(start, start + len), DEFAULT_TM_OPTIONS);
        const fast = index.tmRawOf(start, start + len);
        expect(naive).not.toBeNull();
        expect(fast).not.toBeNull();
        expect(Math.abs((naive as number) - (fast as number))).toBeLessThan(0.01);
      }
    }
  });

  it('前缀和的 gcCountOf 与朴素计数一致', () => {
    const index = createTmPrefixIndex(seq);
    const slice = seq.slice(10, 30);
    const gc = [...slice].filter((b) => b === 'G' || b === 'C').length;
    expect(index.gcCountOf(10, 30)).toBe(gc);
  });

  it('前缀和对含 N 窗口返回 null', () => {
    const index = createTmPrefixIndex('ACGTACGTNNNNACGTACGT');
    expect(index.tmRawOf(0, 20)).toBeNull();
    // 前缀和返回未取整值，与朴素实现逐个比对
    expect(index.tmRawOf(0, 8)).toBeCloseTo(calculateTmNaive('ACGTACGT') as number, 6);
    expect(index.tmOf(0, 8)).toBe(round1(calculateTmNaive('ACGTACGT') as number));
  });

  it('round1 保留一位小数', () => {
    expect(round1(51.449)).toBe(51.4);
    expect(round1(51.45)).toBe(51.5);
  });
});

describe('gcContent', () => {
  it('常规序列', () => {
    expect(gcContent('GGCC')).toBe(100);
    expect(gcContent('ATAT')).toBe(0);
    expect(gcContent('ATGC')).toBe(50);
  });

  it('1 位小数', () => {
    expect(gcContent('ATGCATGCAT')).toBe(40);
    expect(gcContent('GGGCAT')).toBeCloseTo(66.7, 1);
  });

  it('无可计碱基 → null', () => {
    expect(gcContent('NNNN')).toBeNull();
    expect(gcContent('----')).toBeNull();
    expect(gcContent('')).toBeNull();
  });
});

describe('序列基础工具', () => {
  it('reverseComplement 支持 IUPAC', () => {
    expect(reverseComplement('ATGC')).toBe('GCAT');
    expect(reverseComplement('RYSWKM')).toBe('KMWSRY');
    expect(reverseComplement('atgc')).toBe('GCAT');
  });

  it('sanitizeSequence 清洗数字/空白并保留原始大小写', () => {
    expect(sanitizeSequence('atgc 1234\nACGT\t')).toBe('atgcACGT');
    expect(sanitizeSequence('acgt-NNNN')).toBe('acgt-NNNN');
  });

  it('同聚物检测', () => {
    expect(hasHomopolymer('AAAACGT', 5)).toBe(false);
    expect(hasHomopolymer('AAAAACGT', 5)).toBe(true);
    expect(longestRun('ATTTTTGC')).toBe(5);
  });
});

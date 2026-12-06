/**
 * QA 补充测试｜Tm / GC 边界（ARCHITECTURE §5.1、PRD TM-01）
 *
 * 覆盖既有 tm.spec.ts 未覆盖的空白：
 *   - 长度两端：8 bp（下界可用）与 60 bp（远超出引物长度）
 *   - 含 N / 简并 / gap 字符 → 必须 null（宁可不说，不给错数）
 *   - 全 AT / 全 GC 极值（Tm 可能为负或 > 100 ℃）
 *   - 前缀和实现（引物设计 O(1) 入口）与朴素实现在极值窗口上必须一致
 */
import { describe, expect, it } from 'vitest';

import { gcContent } from '../../core/seq';
import {
  DEFAULT_TM_OPTIONS,
  calculateTm,
  calculateTmDebug,
  calculateTmNaive,
  createTmPrefixIndex,
} from '../../core/tm';

const AT_8 = 'ATATATAT';
const GC_60 = 'GC'.repeat(30);
const AT_60 = 'AT'.repeat(30);

describe('QA Tm 边界｜长度两端', () => {
  it('8 bp 是可用下界：返回有限值，7 bp 返回 null', () => {
    const tm8 = calculateTm(AT_8);
    expect(tm8).not.toBeNull();
    expect(Number.isFinite(tm8 as number)).toBe(true);
    expect(calculateTm('ATATATA')).toBeNull();
    expect(calculateTm('')).toBeNull();
  });

  it('60 bp（非引物长度）仍能算出有限值，不返回 NaN / Infinity', () => {
    const tm = calculateTm(GC_60);
    expect(tm).not.toBeNull();
    expect(Number.isFinite(tm as number)).toBe(true);
    const dbg = calculateTmDebug(GC_60);
    expect(Number.isFinite(dbg.dh)).toBe(true);
    expect(Number.isFinite(dbg.ds)).toBe(true);
    expect(dbg.fGC).toBe(1);
  });

  it('大小写不影响结果', () => {
    const upper = calculateTm('ATCGATCGATCGATCG');
    const lower = calculateTm('atcgatcgatcgatcg');
    expect(lower).toBe(upper);
  });
});

describe('QA Tm 边界｜非法碱基', () => {
  it('含 N（任意位置）→ null', () => {
    expect(calculateTm('NATCGATCG')).toBeNull();
    expect(calculateTm('ATCGNATCG')).toBeNull();
    expect(calculateTm('ATCGATCGN')).toBeNull();
    expect(calculateTm('NNNNNNNN')).toBeNull();
  });

  it('含 IUPAC 简并碱基（R / Y / S）→ null', () => {
    expect(calculateTm('ATCGATCR')).toBeNull();
    expect(calculateTm('ATCGATCY')).toBeNull();
  });

  it('含 gap 字符 - → null（比对序列不能当引物算 Tm）', () => {
    expect(calculateTm('ATCG-ATCG')).toBeNull();
  });

  it('前缀和实现对含 N 窗口返回 null，与朴素实现一致', () => {
    const seq = 'ATCGATCGNNNNATCGATCG';
    const index = createTmPrefixIndex(seq);
    expect(index.tmOf(0, 8)).not.toBeNull();
    expect(index.tmOf(4, 14)).toBeNull();
    expect(index.tmOf(12, 20)).not.toBeNull();
    expect(index.tmRawOf(0, 8) as number).toBeCloseTo(calculateTmNaive(seq.slice(0, 8)) as number, 6);
  });
});

describe('QA Tm 边界｜全 AT / 全 GC 极值', () => {
  it('全 AT 8 bp：Tm 很低但仍为有限值（不返回 null、不返回 NaN）', () => {
    const tm = calculateTm(AT_8) as number;
    expect(Number.isFinite(tm)).toBe(true);
    expect(tm).toBeLessThan(20);
    // 记录在报告风险项：8 bp 全 AT 会得到负 Tm（−6.9 ℃）——模型如此，UI 需考虑展示口径
    expect(tm).toBeGreaterThan(-40);
  });

  it('全 GC 60 bp：Tm 可超过 100 ℃，仍为有限值', () => {
    const tm = calculateTm(GC_60) as number;
    expect(Number.isFinite(tm)).toBe(true);
    expect(tm).toBeGreaterThan(90);
    expect(tm).toBeLessThan(130);
  });

  it('GC 含量极端值单调：全 GC > 全 AT', () => {
    expect(calculateTm(GC_60) as number).toBeGreaterThan(calculateTm(AT_60) as number);
  });

  it('GC% 极值：全 GC = 100.0，全 AT = 0.0，无 ACGT = null', () => {
    expect(gcContent(GC_60)).toBe(100);
    expect(gcContent(AT_60)).toBe(0);
    expect(gcContent('NNNNNNNN')).toBeNull();
    expect(gcContent('----')).toBeNull();
    expect(gcContent('')).toBeNull();
  });

  it('GC% 只统计 ACGT，N 与 gap 不进入分母', () => {
    expect(gcContent('GGCC--NN')).toBe(100);
    expect(gcContent('GGCCNNNN')).toBe(100);
    expect(gcContent('GGAA')).toBe(50);
  });

  it('极值序列上前缀和与朴素实现逐窗口一致（差 < 0.01 ℃）', () => {
    const index = createTmPrefixIndex(GC_60);
    for (let s = 0; s + 8 <= GC_60.length; s += 1) {
      const naive = calculateTmNaive(GC_60.slice(s, s + 8));
      const prefix = index.tmRawOf(s, s + 8);
      expect(prefix).not.toBeNull();
      expect(Math.abs((prefix as number) - (naive as number))).toBeLessThan(0.01);
    }
  });
});

describe('QA Tm 边界｜参数单调性（TM-02 方向）', () => {
  const seq = 'ATCGATCGATCGATCGATCG';
  const base = calculateTm(seq, DEFAULT_TM_OPTIONS) as number;

  it('Na⁺ 50 → 100 mM：Tm 上升', () => {
    const high = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, naConc: 100 }) as number;
    expect(high).toBeGreaterThan(base);
  });

  it('引物浓度 0.25 → 1 µM：Tm 上升', () => {
    const high = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, primerConc: 1 }) as number;
    expect(high).toBeGreaterThan(base);
  });

  it('Mg²⁺ 加入（并被 dNTP 抵消）不产生 NaN', () => {
    const noMg = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, mgConc: 0, dntpConc: 0 });
    const withMg = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, mgConc: 2, dntpConc: 0 });
    expect(Number.isFinite(withMg as number)).toBe(true);
    expect(withMg as number).toBeGreaterThan(noMg as number);
    // 游离 Mg²⁺ = Mg − dNTP，被完全络合时回到无镁口径
    const quenched = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, mgConc: 2, dntpConc: 2 });
    expect(Number.isFinite(quenched as number)).toBe(true);
    expect(quenched).toBe(noMg);
  });

  it('非法盐浓度（0）回落到默认值而不是 −Infinity', () => {
    const tm = calculateTm(seq, { ...DEFAULT_TM_OPTIONS, naConc: 0 });
    expect(Number.isFinite(tm as number)).toBe(true);
  });
});

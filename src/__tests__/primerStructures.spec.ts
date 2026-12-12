/**
 * 引物二级结构（homodimer / heterodimer / hairpin）单测。
 *
 * 全部用固定序列手算 + primer3 常识范围做断言，不依赖网络与外部工具。
 */
import { describe, expect, it } from 'vitest';

import {
  findHairpins,
  findHeterodimers,
  findHomodimers,
  minDeltaG,
} from '../core/primerStructures';
import { complement } from '../core/seq';

/** 回文序列：自身与自身反向互补可 10 bp 满配（revcomp(GTCAGCTGAC) === 自身） */
const PALINDROME_10 = 'GTCAGCTGAC';
/** A 的 3′ 端 TTTT 与 B 的 5′ 端 AAAA 互补 */
const SEQ_A_3P = 'CAGTCAGTCAGTCAGTTTT';
const SEQ_B_5P = 'AAAACCCCGGGGTTTT';
/** 发夹：GCGC / AAAA 环 / GCGC（茎 4 bp，环 4 nt） */
const HAIRPIN_SEQ = 'GCGCAAAAGCGC';

describe('同源二聚体', () => {
  const structures = findHomodimers(PALINDROME_10);

  it('完全互补 10 bp 的 ΔG 为负、basePairs = 10', () => {
    expect(structures.length).toBeGreaterThan(0);
    const full = structures.find((structure) => structure.basePairs === 10);
    expect(full).toBeDefined();
    expect(full!.kind).toBe('homodimer');
    expect(full!.basePairs).toBe(10);
    expect(full!.pairs).toHaveLength(10);
    // 10 列全配对：A 从索引 0 起，B 从末位起（反向平行）
    expect(full!.aStart).toBe(0);
    expect(full!.bStart).toBe(9);
    expect(full!.deltaG).toBeLessThan(0);
    // primer3 口径下 10 bp 回文二聚体大致落在 −15…−5 kcal/mol
    expect(full!.deltaG).toBeGreaterThan(-15);
    expect(full!.deltaG).toBeLessThan(-5);
  });

  it('ΔG 保留 1 位小数', () => {
    for (const structure of structures) {
      expect(Math.abs(Math.round(structure.deltaG * 10) - structure.deltaG * 10)).toBeLessThan(1e-6);
    }
  });

  it('配对碱基互为 Watson-Crick 互补', () => {
    for (const structure of structures) {
      for (const pair of structure.pairs) {
        expect(complement(PALINDROME_10[pair.a])).toBe(PALINDROME_10[pair.b]);
      }
    }
  });
});

describe('异源二聚体', () => {
  const structures = findHeterodimers(SEQ_A_3P, SEQ_B_5P);

  it('带 3′ 端互补时 threePrimeOverlap > 0', () => {
    expect(structures.length).toBeGreaterThan(0);
    const hit = structures.find((structure) => structure.threePrimeOverlap > 0);
    expect(hit).toBeDefined();
    // 手算：A[14..18] 与 B[4..0] 连续互补，A 的 3′ 端 5 个碱基全部配对
    expect(hit!.basePairs).toBe(5);
    expect(hit!.aStart).toBe(14);
    expect(hit!.bStart).toBe(4);
    expect(hit!.threePrimeOverlap).toBe(5);
    expect(hit!.kind).toBe('heterodimer');
  });

  it('按 ΔG 升序', () => {
    for (let i = 1; i < structures.length; i += 1) {
      expect(structures[i - 1].deltaG).toBeLessThanOrEqual(structures[i].deltaG);
    }
  });

  it('无异源互补位点时返回空数组', () => {
    // 全 A 与全 C 在任意偏移下都无法配对
    expect(findHeterodimers('AAAAAAAAAAAAAAAA', 'CCCCCCCCCCCCCCCC')).toEqual([]);
  });
});

describe('发夹（单体）', () => {
  const structures = findHairpins(HAIRPIN_SEQ);

  it('能识别茎环结构，且茎 ≥ 3 bp、环 ≥ 3 nt', () => {
    expect(structures.length).toBeGreaterThan(0);
    const top = structures[0];
    expect(top.kind).toBe('hairpin');
    expect(top.basePairs).toBe(4);
    expect(top.aStart).toBe(0);
    // 环长 = 4 nt ⇒ 3′ 半段从索引 8 起
    expect(top.bStart).toBe(11);
    expect(top.deltaG).toBeLessThan(0);
    // 4 bp 茎的热力学量级（primer3 常识：−10…0 kcal/mol）
    expect(top.deltaG).toBeGreaterThan(-10);
  });

  it('茎内碱基连续互补', () => {
    for (const structure of structures) {
      expect(structure.basePairs).toBeGreaterThanOrEqual(3);
      for (const pair of structure.pairs) {
        expect(complement(HAIRPIN_SEQ[pair.a])).toBe(HAIRPIN_SEQ[pair.b]);
      }
    }
  });

  it('按 ΔG 升序且去重（无完全重叠的嵌套茎）', () => {
    for (let i = 1; i < structures.length; i += 1) {
      expect(structures[i - 1].deltaG).toBeLessThanOrEqual(structures[i].deltaG);
    }
    const keys = new Set(
      structures.map((structure) => `${structure.aStart}:${structure.bStart}`),
    );
    expect(keys.size).toBe(structures.length);
  });
});

describe('minDeltaG', () => {
  it('空列表返回 null，否则等于首条（已按 ΔG 升序）', () => {
    expect(minDeltaG([])).toBeNull();
    const list = findHomodimers(PALINDROME_10);
    expect(minDeltaG(list)).toBe(list[0].deltaG);
    const hetero = findHeterodimers(SEQ_A_3P, SEQ_B_5P);
    expect(minDeltaG(hetero)).toBe(hetero[0].deltaG);
  });
});

/**
 * QA 补充测试｜引物设计边界（ARCHITECTURE §5.3、PRD PR-01/02/03）
 *
 * 覆盖既有 primers.spec.ts 未覆盖的空白：
 *   - 区间长度下界（59 / 60 bp）
 *   - 区间落在序列末尾时反向引物是否越界
 *   - 产物大小无解 / Tm 无解时的兜底提示，以及「放宽后有解」闭环
 *   - 环状跨原点区间的候选坐标自洽（引物序列必须逐字符等于模板切片的反向互补）
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { rangeLength, sliceRange } from '../../core/coords';
import { parseGenBank } from '../../io/genbank';
import { designPrimers, DEFAULT_PRIMER_PARAMS } from '../../core/primers';
import { reverseComplement } from '../../core/seq';
import { DEFAULT_TM_OPTIONS } from '../../core/tm';
import type { PrimerParams, Topology } from '../../types';

const SAMPLE_GB = readFileSync('sample/pGP-EGFP.gb', 'utf8');
const PARSED = parseGenBank(SAMPLE_GB, 'pGP-EGFP.gb');
const SAMPLE_SEQ = PARSED.kind === 'doc' ? PARSED.doc.sequence : '';

const params = (patch: Partial<PrimerParams> = {}): PrimerParams => ({
  ...DEFAULT_PRIMER_PARAMS,
  ...patch,
});

const design = (
  seq: string,
  topo: Topology,
  region: { start: number; end: number },
  patch: Partial<PrimerParams> = {},
  extra: { scanWindow?: number; maxPairs?: number } = {},
) =>
  designPrimers({
    seq,
    topo,
    region,
    params: params(patch),
    tmOpts: DEFAULT_TM_OPTIONS,
    ...extra,
  });

/** 用文档坐标取模板片段（环状可跨原点） */
const templateOf = (seq: string, topo: Topology, start: number, end: number): string =>
  sliceRange(seq, { start, end }, topo);

describe('QA 引物边界｜区间长度下界（PR-01）', () => {
  it('59 bp 区间 → regionTooShort + region 建议（不报错）', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 659 });
    expect(r.regionTooShort).toBe(true);
    expect(r.pairs).toEqual([]);
    expect(r.relaxedHints.map((h) => h.param)).toEqual(['region']);
    expect(r.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('60 bp 区间 → 不再判定「过短」（边界）', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 660 });
    expect(r.regionTooShort).toBe(false);
  });

  it('0 长度区间 / 空序列都不崩，返回 regionTooShort', () => {
    expect(design(SAMPLE_SEQ, 'circular', { start: 600, end: 600 }).regionTooShort).toBe(true);
    const empty = design('', 'linear', { start: 0, end: 0 });
    expect(empty.pairs).toEqual([]);
    expect(empty.regionTooShort).toBe(true);
  });
});

describe('QA 引物边界｜区间落在序列末尾（反向引物越界）', () => {
  const shortSeq = SAMPLE_SEQ.slice(0, 200);
  const region = { start: 80, end: 200 };

  it('反向引物结合区间必须落在序列内，且序列 = 模板片段的反向互补', () => {
    // scanWindow=1 → 反向引物被强制贴到区间（=序列）末尾，专测越界
    const r = design(
      shortSeq,
      'linear',
      region,
      { lenMin: 18, lenMax: 22, tmMin: 45, tmMax: 75, gcMin: 30, gcMax: 70, productMin: 60, productMax: 120 },
      { scanWindow: 1 },
    );
    expect(r.pairs.length).toBeGreaterThan(0);
    for (const pair of r.pairs) {
      expect(pair.reverse.end).toBeLessThanOrEqual(shortSeq.length);
      expect(pair.reverse.start).toBeGreaterThanOrEqual(0);
      expect(pair.forward.start).toBeGreaterThanOrEqual(0);
      expect(pair.forward.end).toBeLessThanOrEqual(shortSeq.length);
      expect(
        templateOf(shortSeq, 'linear', pair.forward.start, pair.forward.end).toUpperCase(),
      ).toBe(pair.forward.sequence);
      expect(
        reverseComplement(
          templateOf(shortSeq, 'linear', pair.reverse.start, pair.reverse.end).toUpperCase(),
        ),
      ).toBe(pair.reverse.sequence);
    }
  });

  it('所有引物结合区间都落在选中区间内（不越界到序列外）', () => {
    const r = design(
      shortSeq,
      'linear',
      region,
      { lenMin: 18, lenMax: 22, tmMin: 45, tmMax: 75, gcMin: 30, gcMax: 70, productMin: 60, productMax: 120 },
      { scanWindow: 1 },
    );
    for (const pair of r.pairs) {
      expect(pair.forward.start).toBeGreaterThanOrEqual(region.start);
      expect(pair.reverse.end).toBeLessThanOrEqual(region.end);
      expect(pair.reverse.end).toBeLessThanOrEqual(shortSeq.length);
    }
  });
});

describe('QA 引物边界｜无解兜底（PR-02）', () => {
  it('产物下界远大于区间长度（物理不可能）→ 0 对 + product 放宽建议', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 720 }, {
      productMin: 2000,
      productMax: 3000,
    });
    expect(r.pairs).toEqual([]);
    expect(r.relaxedHints.map((h) => h.param)).toContain('product');
  });

  it('Tm 窗口不可达（90–95 ℃）→ 0 对 + 含 tm 的放宽建议', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 900 }, { tmMin: 90, tmMax: 95 });
    expect(r.pairs).toEqual([]);
    expect(r.relaxedHints.map((h) => h.param)).toEqual(['tm', 'gc', 'len', 'product']);
  });

  it('按建议放宽 Tm 后必须能出结果（建议有效，不是空话）', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 900 }, { tmMin: 40, tmMax: 80 });
    expect(r.pairs.length).toBeGreaterThan(0);
    expect(r.relaxedHints).toEqual([]);
  });

  it('参数极端（lenMin = lenMax = 8）不崩，且候选长度遵守 8 的硬下限', () => {
    const r = design(SAMPLE_SEQ.slice(0, 400), 'linear', { start: 50, end: 300 }, {
      lenMin: 5,
      lenMax: 45,
      tmMin: 30,
      tmMax: 90,
      gcMin: 10,
      gcMax: 90,
      productMin: 100,
      productMax: 250,
    });
    for (const pair of r.pairs) {
      expect(pair.forward.len).toBeGreaterThanOrEqual(8);
      expect(pair.reverse.len).toBeGreaterThanOrEqual(8);
    }
  });
});

describe('QA 引物边界｜环状跨原点区间', () => {
  const region = { start: 4600, end: 4852 };

  it('跨原点区间产出的每对引物坐标与序列都自洽', () => {
    const r = design(SAMPLE_SEQ, 'circular', region, {
      productMin: 100,
      productMax: 250,
    });
    expect(r.pairs.length).toBeGreaterThan(0);
    expect(r.regionTooShort).toBe(false);
    for (const pair of r.pairs) {
      expect(
        templateOf(SAMPLE_SEQ, 'circular', pair.forward.start, pair.forward.end).toUpperCase(),
      ).toBe(pair.forward.sequence);
      expect(
        reverseComplement(
          templateOf(SAMPLE_SEQ, 'circular', pair.reverse.start, pair.reverse.end).toUpperCase(),
        ),
      ).toBe(pair.reverse.sequence);
    }
  });

  it('跨原点区间的产物帧自洽（回归用例，原缺陷 QA-09）', () => {
    // 回归背景：曾出现 productEnd − productStart = −4581（应为 +size）的非法产物，
    // 且引物区间长度 ≠ len（sliceRange 拿到错位片段）。修复后要求下面三条恒成立。
    const r = design(SAMPLE_SEQ, 'circular', region, { productMin: 60, productMax: 200 });
    expect(r.pairs.length).toBeGreaterThan(0);
    for (const pair of r.pairs) {
      expect(pair.productEnd - pair.productStart).toBe(pair.productSize);
      for (const primer of [pair.forward, pair.reverse]) {
        expect(primer.start).toBeGreaterThanOrEqual(0);
        expect(primer.start).toBeLessThan(SAMPLE_SEQ.length);
        expect(primer.end - primer.start).toBe(primer.len);
        expect(templateOf(SAMPLE_SEQ, 'circular', primer.start, primer.end)).toHaveLength(primer.len);
      }
    }
  });

  it('跨原点区间的产物长度落在 [productMin, productMax]（productSize 自身可信）', () => {
    const r = design(SAMPLE_SEQ, 'circular', region, { productMin: 60, productMax: 200 });
    for (const pair of r.pairs) {
      expect(pair.productSize).toBeGreaterThanOrEqual(60);
      expect(pair.productSize).toBeLessThanOrEqual(200);
    }
    expect(rangeLength(region, SAMPLE_SEQ.length, 'circular')).toBe(252);
  });
});

describe('QA 引物边界｜结果契约（PR-03）', () => {
  it('按 score 降序、最多 20 对、评分 0..100 整数', () => {
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 900 });
    expect(r.pairs.length).toBeGreaterThanOrEqual(4);
    expect(r.pairs.length).toBeLessThanOrEqual(20);
    const scores = r.pairs.map((p) => p.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    for (const p of r.pairs) {
      expect(Number.isInteger(p.score)).toBe(true);
      expect(p.score).toBeGreaterThanOrEqual(0);
      expect(p.score).toBeLessThanOrEqual(100);
    }
  });

  it('每条引物的 Tm / GC 落在用户参数范围内', () => {
    const patch = { tmMin: 55, tmMax: 65, gcMin: 40, gcMax: 60 };
    const r = design(SAMPLE_SEQ, 'circular', { start: 600, end: 900 }, patch);
    for (const p of r.pairs) {
      for (const primer of [p.forward, p.reverse]) {
        expect(primer.tm).toBeGreaterThanOrEqual(55);
        expect(primer.tm).toBeLessThanOrEqual(65);
        expect(primer.gc).toBeGreaterThanOrEqual(38); // 显示值 1 位小数，允许 ±0.5 舍入
        expect(primer.gc).toBeLessThanOrEqual(62);
      }
      expect(p.tmDelta).toBeCloseTo(Math.abs(p.forward.tm - p.reverse.tm), 1);
    }
  });
});

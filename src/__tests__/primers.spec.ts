import { describe, expect, it } from 'vitest';

import { rangeLength } from '../core/coords';
import {
  DEFAULT_PRIMER_PARAMS,
  candidateToPrimer,
  designPrimers,
  detectPrimerWarnings,
  endDimerRun,
  hairpinStem,
  selfDimerRun,
} from '../core/primers';
import { reverseComplement } from '../core/seq';
import { DEFAULT_TM_OPTIONS } from '../core/tm';
import { LONG_REFERENCE, PLASMID_LENGTH, PLASMID_SEQ } from './fixtures';

const baseInput = {
  seq: PLASMID_SEQ,
  topo: 'circular' as const,
  region: { start: 600, end: 900 },
  params: DEFAULT_PRIMER_PARAMS,
  tmOpts: DEFAULT_TM_OPTIONS,
};

describe('designPrimers 主流程（pEGFP-N1 [600,900) 回测）', () => {
  const result = designPrimers(baseInput);

  it('默认参数下返回 ≥ 4 对', () => {
    expect(result.pairs.length).toBeGreaterThanOrEqual(4);
    expect(result.regionTooShort).toBe(false);
  });

  it('按 score 降序', () => {
    for (let i = 1; i < result.pairs.length; i += 1) {
      expect(result.pairs[i - 1].score).toBeGreaterThanOrEqual(result.pairs[i].score);
    }
  });

  it('产物区间与长度自洽', () => {
    for (const pair of result.pairs) {
      expect(pair.productStart).toBe(pair.forward.start);
      expect(pair.productEnd).toBe(pair.reverse.end);
      expect(pair.productSize).toBe(pair.reverse.end - pair.forward.start);
      expect(pair.productSize).toBeGreaterThanOrEqual(DEFAULT_PRIMER_PARAMS.productMin);
      expect(pair.productSize).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.productMax);
    }
  });

  it('参数范围内（Tm / GC / 长度）', () => {
    for (const pair of result.pairs) {
      for (const p of [pair.forward, pair.reverse]) {
        expect(p.len).toBeGreaterThanOrEqual(DEFAULT_PRIMER_PARAMS.lenMin);
        expect(p.len).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.lenMax);
        expect(p.tm).toBeGreaterThanOrEqual(DEFAULT_PRIMER_PARAMS.tmMin - 0.05);
        expect(p.tm).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.tmMax + 0.05);
        expect(p.gc).toBeGreaterThanOrEqual(DEFAULT_PRIMER_PARAMS.gcMin - 0.05);
        expect(p.gc).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.gcMax + 0.05);
      }
    }
  });

  it('Primer.sequence 不变量：forward / reverse 各 10 条', () => {
    const samples = result.pairs.slice(0, 10);
    expect(samples.length).toBeGreaterThan(0);
    for (const pair of samples) {
      const f = pair.forward;
      expect(f.strand).toBe(1);
      expect(f.sequence).toBe(PLASMID_SEQ.slice(f.start, f.end));

      const r = pair.reverse;
      expect(r.strand).toBe(-1);
      expect(r.sequence).toBe(reverseComplement(PLASMID_SEQ.slice(r.start, r.end)));
    }
  });

  it('score 在 0..100 且为整数', () => {
    for (const pair of result.pairs) {
      expect(Number.isInteger(pair.score)).toBe(true);
      expect(pair.score).toBeGreaterThanOrEqual(0);
      expect(pair.score).toBeLessThanOrEqual(100);
    }
  });
});

describe('designPrimers 无解与降级', () => {
  it('选区 < 60 bp → regionTooShort + region 建议', () => {
    const res = designPrimers({ ...baseInput, region: { start: 0, end: 40 } });
    expect(res.regionTooShort).toBe(true);
    expect(res.pairs).toHaveLength(0);
    expect(res.relaxedHints[0].param).toBe('region');
  });

  it('Tm 窗口不可达 → 空结果 + 4 条放宽建议（含 tm）', () => {
    const res = designPrimers({
      ...baseInput,
      params: { ...DEFAULT_PRIMER_PARAMS, tmMin: 90, tmMax: 95 },
    });
    expect(res.pairs).toHaveLength(0);
    expect(res.regionTooShort).toBe(false);
    expect(res.relaxedHints.map((h) => h.param)).toContain('tm');
    expect(res.relaxedHints.map((h) => h.param)).toContain('gc');
    expect(res.relaxedHints.map((h) => h.param)).toContain('len');
    expect(res.relaxedHints.map((h) => h.param)).toContain('product');
  });

  it('环状区域跨原点也能设计（region 4600..4852）', () => {
    const res = designPrimers({
      ...baseInput,
      region: { start: 4600, end: PLASMID_LENGTH + 200 },
    });
    expect(res.regionTooShort).toBe(false);
    // 至少不抛错且 evaluatedPairs 有值
    expect(res.evaluatedPairs).toBeGreaterThanOrEqual(0);
    for (const pair of res.pairs) {
      expect(
        rangeLength({ start: pair.productStart, end: pair.productEnd }, PLASMID_LENGTH, 'circular'),
      ).toBe(pair.productSize);
    }
  });

  it('20 kb 序列设计 ≤ 500 ms', () => {
    const t0 = performance.now();
    const res = designPrimers({
      seq: LONG_REFERENCE,
      topo: 'linear',
      region: { start: 1000, end: 2900 },
      params: DEFAULT_PRIMER_PARAMS,
      tmOpts: DEFAULT_TM_OPTIONS,
    });
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(500);
    expect(res.elapsedMs).toBeGreaterThanOrEqual(0);
  });
});

describe('引物警示', () => {
  it('同聚物：有 / 无 / 边界', () => {
    expect(detectPrimerWarnings('AAAAACGTACGTACGTACGT')).toContain('homopolymer');
    expect(detectPrimerWarnings('ACGTACGTACGTACGTACGT')).not.toContain('homopolymer');
    // 恰好 4 个同碱基不触发（阈值 5）
    expect(detectPrimerWarnings('AAAACGTACGTACGTACGT')).not.toContain('homopolymer');
  });

  it('发夹：有 / 无', () => {
    // 6 bp 茎（GCGCGC，自互补）+ 4 nt 环
    expect(hairpinStem('GCGCGCAAAAGCGCGC')).toBe(6);
    expect(hairpinStem('AGGTAGACGTGCGGTCCCGA')).toBe(0);
    expect(detectPrimerWarnings('GCGCGCAAAAGCGCGC')).toContain('hairpin');
    expect(detectPrimerWarnings('AGGTAGACGTGCGGTCCCGA')).not.toContain('hairpin');
  });

  it('自身二聚体：有 / 无', () => {
    expect(selfDimerRun('ATATATAT')).toBeGreaterThanOrEqual(5);
    expect(detectPrimerWarnings('ATATATAT')).toContain('selfDimer');
    expect(selfDimerRun('AGATGCCAATAACGATCCTA')).toBeLessThan(5);
  });

  it('3′ 端二聚体：有 / 无 / 边界', () => {
    expect(endDimerRun('AAAAAAAA', 'TTTTTTTT')).toBe(8);
    // 自身相同序列不构成 3′ 端互补（< 4 阈值）
    expect(endDimerRun('ACGTACGT', 'ACGTACGT')).toBeLessThan(4);
    expect(endDimerRun('ACGTACGT', 'TGCATGCA')).toBeGreaterThanOrEqual(4);
  });

  it('GC clamp：3′ 端非 G/C 记 gcClampWeak；连续 3 个 G/C 记 gcClampHeavy', () => {
    expect(detectPrimerWarnings('ACGTACGTACGTACGTACATA')).toContain('gcClampWeak');
    expect(detectPrimerWarnings('ACGTACGTACGTACGTACGG')).not.toContain('gcClampWeak');
    expect(detectPrimerWarnings('GCGCGCAAAAGCGCGC')).toContain('gcClampHeavy');
  });
});

describe('candidateToPrimer', () => {
  it('名称按 1-based 起点生成，且保留结合区间', () => {
    const primer = candidateToPrimer(
      {
        start: 600,
        end: 620,
        sequence: PLASMID_SEQ.slice(600, 620),
        tm: 60.1,
        gc: 50,
        len: 20,
        strand: 1,
        warnings: [],
      },
      '#C2410C',
    );
    expect(primer.name).toBe('F-primer-601');
    expect(primer.bindStart).toBe(600);
    expect(primer.bindEnd).toBe(620);
    expect(primer.sequence).toBe(PLASMID_SEQ.slice(600, 620));
  });
});

/**
 * P0 回归：「使用整个序列」也必须能出引物。
 *
 * 旧实现的反向引物只从区间尾部往回扫 120 bp，导致产物长度恒等于整个区间长度
 * （4,732 bp），永远落不进 100–2000，整段设计必然 0 对。
 */
describe('整段区间设计（P0 回归）', () => {
  const wholeLinear = designPrimers({
    seq: PLASMID_SEQ,
    topo: 'linear',
    region: { start: 0, end: PLASMID_LENGTH },
    params: DEFAULT_PRIMER_PARAMS,
    tmOpts: DEFAULT_TM_OPTIONS,
  });
  const wholeCircular = designPrimers({
    seq: PLASMID_SEQ,
    topo: 'circular',
    region: { start: 0, end: PLASMID_LENGTH },
    params: DEFAULT_PRIMER_PARAMS,
    tmOpts: DEFAULT_TM_OPTIONS,
  });

  it('4,732 bp 整段（线状）返回 ≥ 4 对', () => {
    expect(wholeLinear.pairs.length).toBeGreaterThanOrEqual(4);
    expect(wholeLinear.regionTooShort).toBe(false);
  });

  it('4,732 bp 整段（环状）返回 ≥ 4 对', () => {
    expect(wholeCircular.pairs.length).toBeGreaterThanOrEqual(4);
  });

  it('产物长度落在参数区间内，且按 score 降序', () => {
    for (const pair of wholeLinear.pairs) {
      expect(pair.productSize).toBeGreaterThanOrEqual(DEFAULT_PRIMER_PARAMS.productMin);
      expect(pair.productSize).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.productMax);
    }
    const scores = wholeLinear.pairs.map((pair) => pair.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('候选引物能在序列上精确定位，产物长度 = 反向终点 − 正向起点', () => {
    const pair = wholeLinear.pairs[0];
    expect(pair).toBeDefined();
    // 正向引物 5'→3' 必须与模板正链逐字符一致
    expect(PLASMID_SEQ.slice(pair.forward.start, pair.forward.end)).toBe(pair.forward.sequence);
    // 反向引物是结合区间的反向互补
    expect(reverseComplement(PLASMID_SEQ.slice(pair.reverse.start, pair.reverse.end))).toBe(
      pair.reverse.sequence,
    );
    expect(pair.productSize).toBe(pair.reverse.end - pair.forward.start);
  });

  it('不再给出「产物 = 区间长度」这种不可行的放宽建议', () => {
    const productHint = wholeLinear.relaxedHints.find((hint) => hint.param === 'product');
    if (productHint !== undefined) {
      expect(productHint.suggested.max).toBeLessThanOrEqual(DEFAULT_PRIMER_PARAMS.productMax);
    }
  });
});

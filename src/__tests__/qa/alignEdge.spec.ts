/**
 * QA 补充测试｜测序比对边界（ARCHITECTURE §5.4、PRD AL-01/02/03）
 *
 * 覆盖既有 align.spec.ts 未覆盖的空白：
 *   - 读段与参考完全无关（随机序列，不是低复杂度重复）
 *   - 读段含 N（中段 / 前导 / 尾随）
 *   - 读段反向互补 / 参考比读段短 / 短读段阈值
 *   - 环状参考下读段完全落在序列末尾
 *   - diffs 里 refBase / queryBase 必须与真实碱基一致（AL-02 差异展示的数据源）
 */
import { describe, expect, it } from 'vitest';

import { alignPair, DEFAULT_ALIGN_OPTIONS } from '../../core/align';
import { reverseComplement } from '../../core/seq';
import { PLASMID_LENGTH, PLASMID_SEQ, makeRandomSequence } from '../fixtures';

describe('QA 比对边界｜无关读段与长度异常', () => {
  it('完全无关的随机 800 bp → 不返回匹配（null 或低一致度），且不抛异常', () => {
    const unrelated = makeRandomSequence(800, 987654321);
    const r = alignPair(PLASMID_SEQ, unrelated, 'circular');
    if (r !== null) {
      expect(r.identity).toBeLessThan(60);
    } else {
      expect(r).toBeNull();
    }
  });

  it('低复杂度读段（GC 重复）→ null，不误报', () => {
    expect(alignPair(PLASMID_SEQ, 'GC'.repeat(200), 'circular')).toBeNull();
    expect(alignPair(PLASMID_SEQ, 'A'.repeat(200), 'circular')).toBeNull();
  });

  it('参考比读段还短 → null，不崩', () => {
    const shortRef = PLASMID_SEQ.slice(0, 40);
    const read = PLASMID_SEQ.slice(10, 90);
    expect(alignPair(shortRef, read, 'linear')).toBeNull();
  });

  it('极短读段（12 bp = k）默认被阈值拦下；同时放宽 minSeedVotes / minAlignedLength 才能比对', () => {
    const ref = PLASMID_SEQ.slice(0, 200);
    const read = PLASMID_SEQ.slice(50, 62); // 12 bp，只能产生 1 个 k-mer 种子
    expect(alignPair(ref, read, 'linear')).toBeNull();
    expect(alignPair(ref, read, 'linear', { minAlignedLength: 10 })).toBeNull();
    const relaxed = alignPair(ref, read, 'linear', { minAlignedLength: 10, minSeedVotes: 1 });
    expect(relaxed).not.toBeNull();
    expect(relaxed?.identity).toBe(100);
    expect(relaxed?.refRange).toEqual({ start: 50, end: 62 });
  });

  it('空读段 / 空参考 → null', () => {
    expect(alignPair(PLASMID_SEQ, '', 'circular')).toBeNull();
    expect(alignPair('', PLASMID_SEQ, 'circular')).toBeNull();
  });
});

describe('QA 比对边界｜读段含 N', () => {
  const start = 200;
  const core = PLASMID_SEQ.slice(start, start + 600);

  it('中段 20 个 N：不崩，位置仍正确，N 不导致位置漂移超过 25 bp', () => {
    const read = `${core.slice(0, 300)}${'N'.repeat(20)}${core.slice(320)}`;
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    expect(Math.abs(got.refRange.start - start)).toBeLessThan(25);
    expect(got.mismatchCount + got.insertionCount + got.deletionCount).toBeGreaterThanOrEqual(20);
    expect(got.identity).toBeGreaterThan(80);
  });

  it('尾随 50 个 N：仍能定位（Sanger 常见低质量尾部）', () => {
    const read = `${core}${'N'.repeat(50)}`;
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    expect(Math.abs((r as NonNullable<typeof r>).refRange.start - start)).toBeLessThan(25);
  });

  it('前导 30 个 N：软剪切后定位，N 不计入 identity 分母', () => {
    const read = `${'N'.repeat(30)}${core}`;
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    // 修复后语义：头尾 N 是 soft-clip（Sanger 低质量区），不是错配
    expect(got.clippedStart).toBe(30);
    expect(got.mismatchCount).toBe(0);
    expect(got.identity).toBeGreaterThanOrEqual(99);
    expect(Math.abs(got.refRange.start - start)).toBeLessThan(25);
  });

  it('【QA-08 已修复】前导 58 个 N：软剪切后可定位，覆盖区间与一致度正常', () => {
    // 旧实现：58 个 N 头会让 bandedGotoh 在参考窗口左界回溯失败 → 整段返回 null，
    // 界面上显示「未找到匹配区段」。现在头尾 N 一律软剪切（不进种子投票、不进分母）。
    const read = `${'N'.repeat(58)}${core}`;
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    expect(got.clippedStart).toBe(58);
    expect(got.identity).toBeGreaterThanOrEqual(99);
    expect(Math.abs(got.refRange.start - start)).toBeLessThan(25);
    expect(got.queryRange.start).toBe(58);
  });

  it('前导 55 / 30 / 0 个 N 结果一致（不再有阈值边界）', () => {
    for (const n of [0, 30, 55, 58, 90]) {
      const read = `${'N'.repeat(n)}${core}`;
      const r = alignPair(PLASMID_SEQ, read, 'circular');
      expect(r, `leading N = ${n}`).not.toBeNull();
      expect(Math.abs((r as NonNullable<typeof r>).refRange.start - start)).toBeLessThan(25);
    }
  });

  it('全是 N 的读段 → null（不崩）', () => {
    expect(alignPair(PLASMID_SEQ, 'N'.repeat(200), 'circular')).toBeNull();
  });
});

describe('QA 比对边界｜方向与差异数据', () => {
  const start = 1000;
  const read = PLASMID_SEQ.slice(start, start + 400);

  it('反向互补读段：strand = −1 且覆盖区间与正向一致', () => {
    const fwd = alignPair(PLASMID_SEQ, read, 'circular');
    const rev = alignPair(PLASMID_SEQ, reverseComplement(read), 'circular');
    expect(fwd).not.toBeNull();
    expect(rev).not.toBeNull();
    expect(fwd?.strand).toBe(1);
    expect(rev?.strand).toBe(-1);
    expect(rev?.refRange.start).toBe(fwd?.refRange.start);
  });

  it('单碱基错配：diffs 只 1 条且 refBase / queryBase 与真实碱基一致', () => {
    const mutated = `${read.slice(0, 200)}A${read.slice(201)}`;
    const expectedRefBase = PLASMID_SEQ[start + 200];
    const r = alignPair(PLASMID_SEQ, mutated, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    const mismatches = got.diffs.filter((d) => d.kind === 'mismatch');
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0].refBase).toBe(expectedRefBase);
    expect(mismatches[0].queryBase).toBe('A');
    expect(mismatches[0].refPos).toBe(start + 200);
    expect(mismatches[0].length).toBe(1);
  });

  it('identity = matchCount / alignedLength（AL-03 口径）', () => {
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    const got = r as NonNullable<typeof r>;
    expect(got.identity).toBeCloseTo((got.matchCount / got.alignedLength) * 100, 1);
    expect(got.cigar.reduce((acc, op) => acc + op.length, 0)).toBe(got.alignedLength);
  });
});

describe('QA 比对边界｜环状参考', () => {
  it('读段完全落在序列末尾：refRange 不越界且起点正确', () => {
    const read = PLASMID_SEQ.slice(PLASMID_LENGTH - 200);
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    expect(got.refRange.start).toBe(PLASMID_LENGTH - 200);
    expect(got.refRange.end).toBe(PLASMID_LENGTH);
    expect(got.identity).toBe(100);
  });

  it('跨原点读段：refRange.end > len（跨原点用 end > length 表示）', () => {
    const read = PLASMID_SEQ.slice(PLASMID_LENGTH - 100) + PLASMID_SEQ.slice(0, 100);
    const r = alignPair(PLASMID_SEQ, read, 'circular');
    expect(r).not.toBeNull();
    const got = r as NonNullable<typeof r>;
    expect(got.refRange.start).toBe(PLASMID_LENGTH - 100);
    expect(got.refRange.end).toBeGreaterThan(PLASMID_LENGTH);
    expect(got.refRange.end - got.refRange.start).toBe(200);
  });

  it('同一读段在 linear 拓扑下不会跨原点匹配', () => {
    const read = PLASMID_SEQ.slice(PLASMID_LENGTH - 100) + PLASMID_SEQ.slice(0, 100);
    const r = alignPair(PLASMID_SEQ, read, 'linear');
    expect(r === null || (r.identity as number) < 100).toBe(true);
  });

  it('默认参数对象不被调用方污染（纯函数）', () => {
    const snapshot = { ...DEFAULT_ALIGN_OPTIONS };
    alignPair(PLASMID_SEQ, PLASMID_SEQ.slice(100, 500), 'circular', { k: 10 });
    expect(DEFAULT_ALIGN_OPTIONS).toEqual(snapshot);
  });
});

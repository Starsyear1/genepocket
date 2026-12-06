import { describe, expect, it } from 'vitest';

import { alignPair } from '../core/align';
import { reverseComplement } from '../core/seq';
import {
  buildLongRead,
  LONG_REFERENCE,
  makeRandomSequence,
  PLASMID_SEQ,
} from './fixtures';

const REF = makeRandomSequence(2000, 505);

/** 生成确定性蛋白序列 */
function makeProtein(length: number, seed: number): string {
  const aa = 'ACDEFGHIKLMNPQRSTVWY';
  let state = seed >>> 0;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out += aa[state % aa.length];
  }
  return out;
}

/** 按固定比例替换碱基（确定性，便于复现） */
function mutateSequence(seq: string, rate: number, seed: number, bases = 'ACGT'): string {
  let state = seed >>> 0;
  const random = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  let out = '';
  for (const base of seq) {
    if (random() >= rate) {
      out += base;
      continue;
    }
    out += bases[(bases.indexOf(base) + 1 + Math.floor(random() * 3)) % bases.length];
  }
  return out;
}

describe('alignPair 完美匹配与反向', () => {
  it('① 正向完美匹配：identity 100%、refRange 起点精确', () => {
    const query = REF.slice(500, 1300);
    const res = alignPair(REF, query, 'linear');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.identity).toBe(100);
    expect(r.strand).toBe(1);
    expect(r.refRange).toEqual({ start: 500, end: 1300 });
    expect(r.mismatchCount).toBe(0);
    expect(r.insertionCount).toBe(0);
    expect(r.deletionCount).toBe(0);
    expect(r.matchCount).toBe(800);
    expect(r.diffs).toHaveLength(0);
  });

  it('② 反向互补读段：strand −1，覆盖区间不变', () => {
    const query = reverseComplement(REF.slice(500, 1300));
    const res = alignPair(REF, query, 'linear');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.strand).toBe(-1);
    expect(r.identity).toBe(100);
    expect(r.refRange.start).toBe(500);
    expect(r.refRange.end).toBe(1300);
  });

  it('③ 1 错配 + 1 缺失 + 1 插入：三类计数各为 1，位置正确', () => {
    const base = REF.slice(500, 1300);
    const mutPos = 100;
    const delPos = 300;
    const insPos = 600;
    const mutBase = base[mutPos] === 'A' ? 'C' : 'A';

    let q = base.slice(0, mutPos) + mutBase + base.slice(mutPos + 1);
    q = q.slice(0, delPos) + q.slice(delPos + 1); // 缺失 1 bp（对应 ref 800）
    q = q.slice(0, insPos) + 'A' + q.slice(insPos); // 插入 1 bp（对应 ref 1100）
    expect(q.length).toBe(base.length);

    const res = alignPair(REF, q, 'linear');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.mismatchCount).toBe(1);
    expect(r.deletionCount).toBe(1);
    expect(r.insertionCount).toBe(1);

    const mismatch = r.diffs.find((d) => d.kind === 'mismatch');
    expect(mismatch?.refPos).toBe(600);
    expect(mismatch?.refBase).toBe(base[mutPos]);
    expect(mismatch?.queryBase).toBe(mutBase);

    const deletion = r.diffs.find((d) => d.kind === 'deletion');
    expect(deletion?.refPos).toBe(800);

    // 插入位置在局部同碱基重复区可以左右滑动几 bp，这是带状比对器的固有歧义；
    // 计数（各 1）是硬断言，坐标给 ±4 容差。
    const insertion = r.diffs.find((d) => d.kind === 'insertion');
    expect(insertion?.refPos).toBeGreaterThanOrEqual(1097);
    expect(insertion?.refPos).toBeLessThanOrEqual(1105);
    expect(insertion?.queryPos).toBeGreaterThanOrEqual(596);
    expect(insertion?.queryPos).toBeLessThanOrEqual(604);
  });

  it('④ 环状跨原点读段（覆盖 4600..4932）不返回 null', () => {
    const query = PLASMID_SEQ.slice(4600) + PLASMID_SEQ.slice(0, 200);
    const res = alignPair(PLASMID_SEQ, query, 'circular');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.identity).toBe(100);
    expect(r.refRange.start).toBe(4600);
    expect(r.refRange.end).toBe(4932);
  });

  it('⑤ 完全无关序列 → null', () => {
    const query = makeRandomSequence(800, 98765);
    expect(alignPair(REF, query, 'linear')).toBeNull();
  });

  it('⑥ 读段含 20 个 N：不崩，N 处计为 mismatch', () => {
    const query = `${REF.slice(500, 700)}${'N'.repeat(20)}${REF.slice(720, 1300)}`;
    const res = alignPair(REF, query, 'linear');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.mismatchCount).toBeGreaterThanOrEqual(20);
    expect(Number.isFinite(r.identity)).toBe(true);
  });
});

describe('alignPair 蛋白模式', () => {
  it('蛋白序列按 BLOSUM62 比对，不做反向互补', () => {
    const ref = makeProtein(300, 2026);
    const query = mutateSequence(ref, 0.02, 99, 'ACDEFGHIKLMNPQRSTVWY');
    const res = alignPair(ref, query, 'linear', { alphabet: 'protein' });
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.strand).toBe(1);
    expect(r.identity).toBeGreaterThan(95);
    expect(r.refRange.start).toBe(0);
    expect(r.refRange.end).toBe(300);
    expect(r.insertionCount).toBe(0);
    expect(r.deletionCount).toBe(0);
  });

  it('蛋白模式可识别插入/缺失', () => {
    const ref = makeProtein(200, 7);
    const query = `${ref.slice(0, 80)}GGG${ref.slice(80, 150)}${ref.slice(151)}`;
    const res = alignPair(ref, query, 'linear', { alphabet: 'protein' });
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.insertionCount).toBeGreaterThanOrEqual(3);
    expect(r.deletionCount).toBeGreaterThanOrEqual(1);
    expect(r.identity).toBeGreaterThan(80);
  });
});

describe('alignPair 双链择优', () => {
  it('正向存在 80% 假比对时，仍选择 99% 的反向互补结果', () => {
    const query = makeRandomSequence(300, 777);
    // 参考里同时放一段 80% 相似的正向诱饵和一段 99% 相似的反向真目标
    const decoy = mutateSequence(query, 0.2, 123);
    const trueReverse = reverseComplement(mutateSequence(query, 0.01, 456));
    const backbone = makeRandomSequence(4000, 42).split('');
    backbone.splice(200, query.length, ...decoy.split(''));
    backbone.splice(2200, query.length, ...trueReverse.split(''));
    const ref = backbone.join('');

    const res = alignPair(ref, query, 'linear');
    expect(res).not.toBeNull();
    const r = res as NonNullable<typeof res>;
    expect(r.strand).toBe(-1);
    expect(r.identity).toBeGreaterThan(95);
    expect(r.matchCount).toBeGreaterThan(280);
  });
});

describe('alignPair 输出结构', () => {
  it('cigar 游程长度之和 = alignedLength，且不出现相邻同类', () => {
    const query = REF.slice(400, 1000);
    const res = alignPair(REF, query, 'linear');
    const r = res as NonNullable<typeof res>;
    const sum = r.cigar.reduce((acc, op) => acc + op.length, 0);
    expect(sum).toBe(r.alignedLength);
    for (let i = 1; i < r.cigar.length; i += 1) {
      expect(r.cigar[i].kind).not.toBe(r.cigar[i - 1].kind);
    }
    expect(r.cigar[0].kind).toBe('M');
  });

  it('diff 按 refPos 升序（环状已取模）', () => {
    const base = REF.slice(500, 1300);
    const q = `${base.slice(0, 50)}T${base.slice(51, 400)}A${base.slice(401)}`;
    const res = alignPair(REF, q, 'linear');
    const r = res as NonNullable<typeof res>;
    expect(r.diffs.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < r.diffs.length; i += 1) {
      expect(r.diffs[i].refPos).toBeGreaterThanOrEqual(r.diffs[i - 1].refPos);
    }
  });

  it('太短的输入直接返回 null', () => {
    expect(alignPair('ACGT', 'ACGT', 'linear')).toBeNull();
  });

  it('禁用反向互补时不判反向', () => {
    const query = reverseComplement(REF.slice(500, 1300));
    expect(alignPair(REF, query, 'linear', { tryReverseComplement: false })).toBeNull();
  });
});

describe('alignPair 性能', () => {
  it('20 kb 参考 + 800 bp 读段 ≤ 120 ms', () => {
    const query = LONG_REFERENCE.slice(9000, 9800);
    const t0 = performance.now();
    const res = alignPair(LONG_REFERENCE, query, 'circular');
    const elapsed = performance.now() - t0;
    expect(res).not.toBeNull();
    expect(elapsed).toBeLessThan(120);
  });

  it('20 kb 参考 + 3 kb 读段 ≤ 350 ms', () => {
    const query = buildLongRead();
    const t0 = performance.now();
    const res = alignPair(LONG_REFERENCE, query, 'circular');
    const elapsed = performance.now() - t0;
    expect(res).not.toBeNull();
    expect(elapsed).toBeLessThan(350);
    expect((res as NonNullable<typeof res>).refRange.start).toBe(7000);
  });
});

import { describe, expect, it } from 'vitest';

import { alignPair } from '../core/align';

/** 确定性伪随机序列，避免重复片段影响种子 */
function makeSequence(length: number, seed = 7): string {
  const bases = 'ACGT';
  let state = seed;
  let out = '';
  for (let index = 0; index < length; index += 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    out += bases[Math.floor(state / 65536) % 4];
  }
  return out;
}

describe('alignPair 完全匹配快速通道', () => {
  it('10 kb 整条序列匹配在毫秒级返回，结果为 100%', () => {
    const sequence = makeSequence(10573);
    const started = Date.now();
    const result = alignPair(sequence, sequence, 'circular');
    const elapsed = Date.now() - started;
    expect(result).not.toBeNull();
    expect(result?.identity).toBe(100);
    expect(result?.matchCount).toBe(10573);
    expect(result?.diffs).toHaveLength(0);
    expect(elapsed).toBeLessThan(200);
  });

  it('读段包含于参考时直接定位，起点正确', () => {
    const reference = makeSequence(3000);
    const read = reference.slice(1200, 2000);
    const result = alignPair(reference, read, 'linear');
    expect(result).not.toBeNull();
    expect(result?.refRange.start).toBe(1200);
    expect(result?.refRange.end).toBe(2000);
    expect(result?.identity).toBe(100);
  });

  it('反向互补读段同样走快速通道，strand 为 −1', () => {
    const reference = makeSequence(3000, 11);
    const read = reference
      .slice(500, 1300)
      .split('')
      .reverse()
      .map((base) => ({ A: 'T', C: 'G', G: 'C', T: 'A' })[base] ?? base)
      .join('');
    const result = alignPair(reference, read, 'linear');
    expect(result).not.toBeNull();
    expect(result?.strand).toBe(-1);
    expect(result?.identity).toBe(100);
  });

  it('有错配时不走快速通道，仍由完整算法给出错配数', () => {
    const reference = makeSequence(2000, 3);
    const mutated = `${reference.slice(0, 600)}A${reference.slice(601)}`;
    if (mutated === reference) {
      return;
    }
    const result = alignPair(reference, mutated, 'linear');
    expect(result).not.toBeNull();
    expect(result?.mismatchCount).toBeGreaterThan(0);
  });
});

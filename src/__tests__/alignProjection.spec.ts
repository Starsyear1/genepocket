/**
 * 对齐可视投影（UI 层纯函数）：
 * 用真实 alignPair 结果验证「参考行 / 符号行 / 测序行」展开正确。
 */
import { describe, expect, it } from 'vitest';

import { alignPair } from '../core/align';
import { projectAlignment, sliceAlignWindow } from '../ui/align/alignProjection';

/**
 * 确定性伪随机参考序列（避免重复序列导致 k-mer 种子投票出现多个等价对角线，
 * 那是测试夹具的问题，不是投影逻辑的问题）。
 */
function makeReference(length: number, seed = 12345): string {
  const bases = 'ACGT';
  let state = seed;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    // 取高位：LCG 低位周期极短，直接用 state%4 会造出高周期性的假序列，
    // 让 k-mer 种子投票出现多个等价对角线（真实质粒不会这样）
    out += bases[Math.floor(state / 65536) % 4];
  }
  return out;
}

const REFERENCE = makeReference(2000);

describe('projectAlignment', () => {
  it('完美匹配：全为 ‖，且无占位', () => {
    const query = REFERENCE.slice(200, 600);
    const result = alignPair(REFERENCE, query, 'linear');
    expect(result).not.toBeNull();
    if (result === null) {
      return;
    }
    const columns = projectAlignment(REFERENCE, query, result);
    expect(columns.length).toBeGreaterThan(0);
    expect(columns.every((column) => column.symbol === '‖')).toBe(true);
    expect(columns[0].refPos).toBe(result.refRange.start);
  });

  it('含错配：出现 ∴ 且坐标对得上', () => {
    const query = REFERENCE.slice(300, 700).split('');
    query[50] = query[50] === 'A' ? 'C' : 'A';
    const mutated = query.join('');
    const result = alignPair(REFERENCE, mutated, 'linear');
    expect(result).not.toBeNull();
    if (result === null) {
      return;
    }
    const columns = projectAlignment(REFERENCE, mutated, result);
    const mismatches = columns.filter((column) => column.symbol === '∴');
    expect(mismatches.length).toBeGreaterThanOrEqual(1);
    expect(mismatches[0].refPos).toBe(300 + 50);
  });

  it('反向互补读段：投影仍与参考同向', () => {
    const forward = REFERENCE.slice(400, 800);
    const rc = forward
      .split('')
      .reverse()
      .map((base) => ({ A: 'T', T: 'A', G: 'C', C: 'G' }[base] ?? 'N'))
      .join('');
    const result = alignPair(REFERENCE, rc, 'linear');
    expect(result).not.toBeNull();
    if (result === null) {
      return;
    }
    expect(result.strand).toBe(-1);
    const columns = projectAlignment(REFERENCE, rc, result);
    expect(columns.every((column) => column.symbol === '‖')).toBe(true);
    expect(columns[0].refPos).toBe(result.refRange.start);
  });

  it('sliceAlignWindow 返回等长三行且包含差异列', () => {
    const query = REFERENCE.slice(500, 900).split('');
    query[120] = query[120] === 'G' ? 'T' : 'G';
    const mutated = query.join('');
    const result = alignPair(REFERENCE, mutated, 'linear');
    expect(result).not.toBeNull();
    if (result === null) {
      return;
    }
    const columns = projectAlignment(REFERENCE, mutated, result);
    const view = sliceAlignWindow(columns, 500 + 120, 1, 30);
    expect(view).not.toBeNull();
    if (view === null) {
      return;
    }
    expect(view.refLine.length).toBe(view.symLine.length);
    expect(view.queryLine.length).toBe(view.symLine.length);
    expect(view.symLine).toContain('∴');
  });

  it('空 CIGAR 时 sliceAlignWindow 返回 null', () => {
    expect(sliceAlignWindow([], 0, 1, 30)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import { findOrfs } from '../core/orfs';
import { reverseComplement } from '../core/seq';

describe('findOrfs 六框扫描', () => {
  it('正链 ORF：ATG..终止子，end 含终止子', () => {
    // ATG(6) AAA GGG TAA(15) → ORF [6,18)，2 个氨基酸
    const seq = 'GGGGCCATGAAAGGGTAAGGGG';
    const orfs = findOrfs(seq, { minAa: 1, includePartial: false });
    const hit = orfs.find((o) => o.strand === 1 && o.start === 6);
    expect(hit).toBeDefined();
    expect(hit?.end).toBe(18);
    expect(hit?.aaLength).toBe(2);
    expect(hit?.hasStop).toBe(true);
  });

  it('负链 ORF 映射回正链坐标且方向为 -1', () => {
    // revcomp(seq) 含 ATG AAAGGG TAA
    const seq = 'GGGGCCTTACCCTTTCATGGGGG';
    const orfs = findOrfs(seq, { minAa: 1, includePartial: false });
    const hit = orfs.find((o) => o.strand === -1 && o.aaLength === 2);
    expect(hit).toBeDefined();
    expect(hit?.start).toBe(6);
    expect(hit?.end).toBe(18);
    expect(hit?.hasStop).toBe(true);
  });

  it('末端缺终止子的 ORF 标记 hasStop=false 且默认包含', () => {
    const seq = 'CCCATGAAAGGGAAAGGG'; // ATG 后无终止，末端截断
    const orfs = findOrfs(seq, { minAa: 1 });
    const hit = orfs.find((o) => o.strand === 1);
    expect(hit).toBeDefined();
    expect(hit?.hasStop).toBe(false);
    expect(hit?.aaLength).toBeGreaterThan(0);
    // includePartial=false 时不返回不完整 ORF
    expect(
      findOrfs(seq, { minAa: 1, includePartial: false }).find((o) => o.strand === 1),
    ).toBeUndefined();
  });

  it('完整 ORF 不受 includePartial 影响', () => {
    const seq = 'GGGCCCATGAAATAAGGG';
    expect(findOrfs(seq, { minAa: 1, includePartial: false }).length).toBeGreaterThan(0);
    expect(findOrfs(seq, { minAa: 1 }).length).toBeGreaterThan(0);
  });

  it('minAa 过滤短 ORF', () => {
    const seq = 'ATGAAATAA'; // 1 个氨基酸
    expect(findOrfs(seq, { minAa: 2 })).toHaveLength(0);
    expect(findOrfs(seq, { minAa: 1 }).length).toBeGreaterThan(0);
  });

  it('pGP-EGFP 演示质粒能找到 EGFP 样 ORF（>= 200 aa）', async () => {
    const { readFileSync } = await import('node:fs');
    const { parseGenBank } = await import('../io/genbank');
    const text = readFileSync('sample/pGP-EGFP.gb', 'utf8');
    const parsed = parseGenBank(text, 'pGP-EGFP.gb') as unknown as {
      doc: { sequence: string; topology: string };
    };
    const orfs = findOrfs(parsed.doc.sequence, { minAa: 100 });
    expect(orfs.length).toBeGreaterThan(0);
    expect(orfs.some((o) => o.aaLength >= 200)).toBe(true);
  });
});

describe('findOrfs 环状序列（0 与末端不是边界）', () => {
  it('正链跨原点 ORF 能找到终止子，不再误报末端缺终止子', () => {
    // 24 bp 环状：20..22 = ATG，跨越原点后 2..5 = TAA 终止
    const seq = 'TATAAC' + 'C'.repeat(14) + 'ATGA';
    // 线性扫描：从 20 的 ATG 出发看不到后面的终止子 → 不完整（或被 minAa 过滤）
    expect(
      findOrfs(seq, { minAa: 1, forward: true, reverse: false }).find((o) => o.start === 20),
    ).toBeUndefined();
    // 环状扫描：跨原点读到 TAA，end 越过序列长度，hasStop=true
    const hit = findOrfs(seq, {
      minAa: 1,
      forward: true,
      reverse: false,
      circular: true,
    }).find((o) => o.start === 20);
    expect(hit).toBeDefined();
    expect(hit?.hasStop).toBe(true);
    expect(hit?.end).toBe(29);
    expect(hit?.aaLength).toBe(1);
  });

  it('负链跨原点 ORF 映射回正链后同样完整', () => {
    const rc = 'TATAAC' + 'C'.repeat(14) + 'ATGA';
    const seq = reverseComplement(rc);
    const hit = findOrfs(seq, {
      minAa: 1,
      forward: false,
      reverse: true,
      circular: true,
    }).find((o) => o.strand === -1 && o.start === 19);
    expect(hit).toBeDefined();
    expect(hit?.hasStop).toBe(true);
    expect(hit?.start).toBe(19);
    expect(hit?.end).toBe(28);
  });

  it('环状无终止子的读框只读一圈，不把双份序列算进去', () => {
    const seq = 'CCC' + 'ATG' + 'CCC'.repeat(10); // 36 bp，该读框无终止子
    const hit = findOrfs(seq, {
      minAa: 1,
      forward: true,
      reverse: false,
      circular: true,
    }).find((o) => o.start === 3);
    expect(hit).toBeDefined();
    expect(hit?.hasStop).toBe(false);
    expect(hit?.end).toBe(39);
    expect(hit?.aaLength).toBe(11);
  });
});

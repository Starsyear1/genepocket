import { describe, expect, it } from 'vitest';

import {
  aaFindAll,
  dnaFindAll,
  normalizeDnaQuery,
  reverseComplementQuery,
} from '../core/search';

describe('normalizeDnaQuery', () => {
  it('去空格、数字、引号，RNA 的 U 按 T 处理', () => {
    expect(normalizeDnaQuery(" 5'-ggg uuu-3' 12 ")).toBe('GGGTTT');
  });

  it('保留非法字母，避免悄悄搜错序列', () => {
    expect(normalizeDnaQuery('GGGL')).toBe('GGGL');
  });
});

describe('reverseComplementQuery', () => {
  it('支持简并碱基', () => {
    expect(reverseComplementQuery('GCN')).toBe('NGC');
    expect(reverseComplementQuery('RYSWKM')).toBe('KMWSRY');
  });
});

describe('dnaFindAll', () => {
  const seq = 'TTTGGGAAACCC';

  it('反向互补也能命中', () => {
    // GGGTTT 的反向互补是 AAACCC，位于 6
    const result = dnaFindAll(seq, 'GGGTTT');
    expect(result.total).toBe(1);
    expect(result.hits[0]).toMatchObject({ start: 6, length: 6 });
  });

  it('粘贴 RNA / 带格式的片段也能命中', () => {
    const result = dnaFindAll(seq, " 5'-ggg uuu-3' ");
    expect(result.total).toBe(1);
    expect(result.hits[0].start).toBe(6);
  });

  it('回文查询不会重复计数', () => {
    const result = dnaFindAll('GAATTCGAATTC', 'GAATTC');
    expect(result.total).toBe(2);
    expect(result.hits.map((hit) => hit.start)).toEqual([0, 6]);
  });

  it('正链命中仍然保留', () => {
    const result = dnaFindAll(seq, 'GGGAAA');
    expect(result.hits[0].start).toBe(3);
  });
});

describe('搜索方向（正向 / 反向 / 双向）', () => {
  // GGGTTT 只以反向互补（AAACCC）的形式存在于 6
  const seq = 'TTTGGGAAACCC';

  it('仅正向：反向互补位点不命中', () => {
    expect(dnaFindAll(seq, 'GGGTTT', 'forward').total).toBe(0);
  });

  it('仅反向：只返回反向互补位点', () => {
    const result = dnaFindAll(seq, 'GGGTTT', 'reverse');
    expect(result.total).toBe(1);
    expect(result.hits[0].start).toBe(6);
  });

  it('默认双向 = 原来的行为', () => {
    expect(dnaFindAll(seq, 'GGGTTT').total).toBe(1);
    expect(dnaFindAll(seq, 'GGGTTT', 'both').total).toBe(1);
  });

  it('回文查询在单向下结果一致（正反相同）', () => {
    expect(dnaFindAll('GAATTCGAATTC', 'GAATTC', 'forward').total).toBe(2);
    expect(dnaFindAll('GAATTCGAATTC', 'GAATTC', 'reverse').total).toBe(2);
  });

  it('氨基酸模式同样按方向过滤读框', () => {
    // 正链 +1 帧：ATG AAA TTT → MKF；反向互补 AAATTT CAT → KFH
    expect(aaFindAll('ATGAAATTT', 'MKF', 'forward').total).toBe(1);
    expect(aaFindAll('ATGAAATTT', 'MKF', 'reverse').total).toBe(0);
    expect(aaFindAll('ATGAAATTT', 'KFH', 'forward').total).toBe(0);
    expect(aaFindAll('ATGAAATTT', 'KFH', 'reverse').total).toBe(1);
  });
});

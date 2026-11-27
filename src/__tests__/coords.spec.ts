import { describe, expect, it } from 'vitest';

import {
  formatGenBankLocation,
  fromDisplayBase,
  linearize,
  normalizeRange,
  parseGenBankLocation,
  rangeLength,
  shiftFeatureAfterEdit,
  sliceRange,
  splitRange,
  toDisplayBase,
  wrapIndex,
  wrapsOrigin,
} from '../core/coords';
import { PLASMID_SEQ } from './fixtures';
import { formatRange } from '../core/format';

const L = 4732;
const SEQ = PLASMID_SEQ;

describe('normalizeRange', () => {
  it('整圈 [0, L) 保持为整圈（不能塌成空区间）', () => {
    expect(normalizeRange(0, L, L, 'circular')).toEqual({ start: 0, end: L });
  });

  it('circular 且 start > end 视为跨原点', () => {
    expect(normalizeRange(4600, 120, L, 'circular')).toEqual({ start: 4600, end: 4852 });
  });

  it('linear 且 start > end 自动交换', () => {
    expect(normalizeRange(120, 4600, L, 'linear')).toEqual({ start: 120, end: 4600 });
  });

  it('circular 的 start 取模，长度夹到 L', () => {
    expect(normalizeRange(L + 10, L + 20, L, 'circular')).toEqual({ start: 10, end: 20 });
    expect(normalizeRange(0, 3 * L, L, 'circular')).toEqual({ start: 0, end: L });
  });

  it('linear 越界夹取', () => {
    expect(normalizeRange(-10, 999999, L, 'linear')).toEqual({ start: 0, end: L });
  });
});

describe('rangeLength / wrapsOrigin', () => {
  it('环状真实长度', () => {
    expect(rangeLength({ start: 4600, end: 4852 }, L, 'circular')).toBe(252);
    expect(rangeLength({ start: 0, end: L }, L, 'circular')).toBe(L);
  });

  it('接受未规范化的跨原点输入', () => {
    expect(rangeLength({ start: 4600, end: 120 }, L, 'circular')).toBe(252);
  });

  it('wrapsOrigin 只认 end > len', () => {
    expect(wrapsOrigin({ start: 4600, end: 4852 }, L)).toBe(true);
    expect(wrapsOrigin({ start: 0, end: 100 }, L)).toBe(false);
  });
});

describe('splitRange / sliceRange', () => {
  it('跨原点拆成两段', () => {
    expect(splitRange({ start: 4600, end: 4852 }, L)).toEqual([
      { start: 4600, end: L },
      { start: 0, end: 120 },
    ]);
  });

  it('不跨原点只有一段', () => {
    expect(splitRange({ start: 10, end: 20 }, L)).toEqual([{ start: 10, end: 20 }]);
  });

  it('空区间返回空数组', () => {
    expect(splitRange({ start: 10, end: 10 }, L)).toEqual([]);
  });

  it('sliceRange 与手工拼接一致（0-based 半开 → 252 个碱基）', () => {
    const got = sliceRange(SEQ, { start: 4600, end: 4852 }, 'circular');
    expect(got.length).toBe(252);
    expect(got).toBe(SEQ.slice(4600) + SEQ.slice(0, 120));
  });
});

describe('wrapIndex / 显示坐标', () => {
  it('取模支持负数', () => {
    expect(wrapIndex(-1, L)).toBe(L - 1);
    expect(wrapIndex(L, L)).toBe(0);
    expect(wrapIndex(L + 5, L)).toBe(5);
  });

  it('0-based ↔ 1-based', () => {
    expect(toDisplayBase(0, L)).toBe(1);
    expect(toDisplayBase(600, L)).toBe(601);
    expect(fromDisplayBase(601, L)).toBe(600);
    // 越界夹取
    expect(fromDisplayBase(-5, L)).toBe(0);
    expect(fromDisplayBase(999999, L)).toBe(L - 1);
  });
});

describe('shiftFeatureAfterEdit（§5.7 判定表）', () => {
  it('① 完全在编辑点左侧 → 不变', () => {
    expect(shiftFeatureAfterEdit({ start: 100, end: 200 }, 300, 10, 0, L, 'linear')).toEqual({
      start: 100,
      end: 200,
    });
  });

  it('② 完全在编辑点右侧 → 整体平移 Δ', () => {
    expect(shiftFeatureAfterEdit({ start: 400, end: 500 }, 300, 10, 5, L, 'linear')).toEqual({
      start: 395,
      end: 495,
    });
  });

  it('③ 编辑点落在特征内部 → end 平移，start 不变（拉长）', () => {
    expect(shiftFeatureAfterEdit({ start: 100, end: 300 }, 200, 10, 20, L, 'linear')).toEqual({
      start: 100,
      end: 310,
    });
  });

  it('④ 删除区间覆盖整个特征 → null', () => {
    expect(shiftFeatureAfterEdit({ start: 200, end: 250 }, 200, 100, 0, L, 'linear')).toBeNull();
  });

  it('⑤ 环状跨原点特征插在内部 → end 增加 insLen，长度随之增加', () => {
    // 文档 §4.5 写的「end 变 4922 / 长度仍 253」与 §5.7 规则表互相矛盾；
    // 这里按 §5.7（规则表，唯一自洽来源）实现：编辑点在特征内部 → 特征被拉长 10 bp。
    const next = shiftFeatureAfterEdit({ start: 4599, end: 4852 }, 4700, 0, 10, L, 'circular');
    expect(next).toEqual({ start: 4599, end: 4862 });
    expect(rangeLength(next as { start: number; end: number }, L, 'circular')).toBe(263);
  });

  it('⑥ 插入点正好在特征起点 → 特征整体右移（插入在特征之前）', () => {
    expect(shiftFeatureAfterEdit({ start: 300, end: 400 }, 300, 0, 5, L, 'linear')).toEqual({
      start: 305,
      end: 405,
    });
  });

  it('⑦ start 落在删除区间内 → start 夹到 at', () => {
    expect(shiftFeatureAfterEdit({ start: 250, end: 400 }, 200, 100, 0, L, 'linear')).toEqual({
      start: 200,
      end: 300,
    });
  });
});

describe('GenBank location 往返', () => {
  const cases: Array<{ range: { start: number; end: number }; strand: 1 | -1; topo: 'linear' | 'circular' }> = [
    { range: { start: 0, end: 1 }, strand: 1, topo: 'circular' },
    { range: { start: 0, end: 100 }, strand: 1, topo: 'circular' },
    { range: { start: 600, end: 626 }, strand: 1, topo: 'circular' },
    { range: { start: 600, end: 626 }, strand: -1, topo: 'circular' },
    { range: { start: 499, end: 580 }, strand: -1, topo: 'circular' },
    { range: { start: 4599, end: 4732 }, strand: 1, topo: 'circular' },
    { range: { start: 4599, end: 4852 }, strand: 1, topo: 'circular' },
    { range: { start: 4599, end: 4852 }, strand: -1, topo: 'circular' },
    { range: { start: 4700, end: 4732 + 30 }, strand: -1, topo: 'circular' },
    { range: { start: 0, end: 4732 }, strand: 1, topo: 'circular' },
    { range: { start: 0, end: 1 }, strand: 1, topo: 'linear' },
    { range: { start: 0, end: 3000 }, strand: 1, topo: 'linear' },
    { range: { start: 99, end: 400 }, strand: 1, topo: 'linear' },
    { range: { start: 99, end: 400 }, strand: -1, topo: 'linear' },
    { range: { start: 2499, end: 2500 }, strand: 1, topo: 'linear' },
    { range: { start: 2499, end: 2500 }, strand: -1, topo: 'linear' },
    { range: { start: 1200, end: 1300 }, strand: 1, topo: 'linear' },
    { range: { start: 1200, end: 1300 }, strand: -1, topo: 'linear' },
    { range: { start: 4731, end: 4732 }, strand: 1, topo: 'circular' },
    { range: { start: 4731, end: 4732 + 1 }, strand: -1, topo: 'circular' },
  ];

  it('20 个用例 format → parse 全部回到原区间', () => {
    for (const c of cases) {
      const text = formatGenBankLocation(c.range, c.topo === 'linear' ? 3000 : L, c.strand, c.topo);
      const parsed = parseGenBankLocation(text, c.topo === 'linear' ? 3000 : L, c.topo);
      expect(parsed.range, text).toEqual(c.range);
      expect(parsed.strand, text).toBe(c.strand);
    }
  });

  it('环状跨原点写成 join(a..len,1..b)', () => {
    expect(formatGenBankLocation({ start: 4599, end: 4852 }, L, -1, 'circular')).toBe(
      'complement(join(4600..4732,1..120))',
    );
    expect(formatGenBankLocation({ start: 4599, end: 4852 }, L, 1, 'circular')).toBe(
      'join(4600..4732,1..120)',
    );
  });

  it('解析 join 的间隙被合并（假设 A2）', () => {
    const parsed = parseGenBankLocation('join(100..200,300..400)', 3000, 'linear');
    expect(parsed.range).toEqual({ start: 99, end: 400 });
  });

  it('解析 < > 不精确边界', () => {
    expect(parseGenBankLocation('<1..50', 3000, 'linear').range).toEqual({ start: 0, end: 50 });
    expect(parseGenBankLocation('>100..200', 3000, 'linear').range).toEqual({ start: 99, end: 200 });
  });

  it('解析 complement(单碱基)', () => {
    expect(parseGenBankLocation('complement(123)', 3000, 'linear')).toEqual({
      range: { start: 122, end: 123 },
      strand: -1,
    });
  });

  it('linear 下越界 end 被夹取', () => {
    expect(formatGenBankLocation({ start: 0, end: 6000 }, L, 1, 'linear')).toBe('1..4732');
  });
});

describe('跨原点单段 location（pYH7 10503..2）', () => {
  const LEN = 10520;

  it('circular 下 a > b 解析为跨原点区间', () => {
    const parsed = parseGenBankLocation('10503..2', LEN, 'circular');
    expect(parsed).toEqual({ range: { start: 10502, end: 10522 }, strand: 1 });
    expect(rangeLength(parsed.range, LEN, 'circular')).toBe(20);
  });

  it('complement 跨原点保持负链', () => {
    expect(parseGenBankLocation('complement(10503..2)', LEN, 'circular')).toEqual({
      range: { start: 10502, end: 10522 },
      strand: -1,
    });
  });

  it('显示为 10,503–2', () => {
    expect(formatRange({ start: 10502, end: 10522 }, LEN, 'circular')).toBe('10,503–2');
  });

  it('linear 下 a > b 仍按最小/最大兜底', () => {
    expect(parseGenBankLocation('300..1', 3000, 'linear').range).toEqual({ start: 0, end: 300 });
  });
});

describe('linearize', () => {
  it('环状从 4600 处线性化', () => {
    const w = linearize(SEQ, 4600, 252, 'circular');
    expect(w.seq).toBe(SEQ.slice(4600) + SEQ.slice(0, 120));
    expect(w.toDoc(0)).toBe(4600);
    expect(w.toDoc(200)).toBe(68);
    expect(w.fromDoc(0)).toBe(132);
  });

  it('线状线性化保持绝对坐标', () => {
    const w = linearize(SEQ, 100, 50, 'linear');
    expect(w.seq).toBe(SEQ.slice(100, 150));
    expect(w.toDoc(7)).toBe(107);
    expect(w.fromDoc(107)).toBe(7);
  });
});

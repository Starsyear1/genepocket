/**
 * QA 补充测试｜坐标系边界（ARCHITECTURE §4）
 *
 * 覆盖既有 coords.spec.ts 未覆盖的空白：
 *   - 0 长度区间在 split / slice / 显示层的表现
 *   - 全长选择（整圈）
 *   - 跨原点区间的 split / merge（编辑后重新取子串）
 *   - GenBank 反向 complement 区间（含跨原点与单碱基）
 *
 * 全部断言以 ARCHITECTURE §4 的不变量为准：
 *   circular: 0 <= start < len && start < end <= start + len
 *   splitRange(pieces) 每段必须落在 [0, len) 内
 */
import { describe, expect, it } from 'vitest';

import {
  formatGenBankLocation,
  fromDisplayBase,
  linearize,
  normRange,
  parseGenBankLocation,
  rangeLength,
  shiftFeatureAfterEdit,
  sliceRange,
  splitRange,
  toDisplayBase,
  wrapIndex,
} from '../../core/coords';
import { formatRange } from '../../core/format';
import { PLASMID_LENGTH, PLASMID_SEQ } from '../fixtures';

describe('QA 坐标边界｜0 长度区间', () => {
  it('0 长度在 splitRange / sliceRange / rangeLength 上都是空', () => {
    const empty = normRange(2400, 2400, PLASMID_LENGTH, 'circular');
    expect(empty.start).toBe(2400);
    expect(empty.end).toBe(2400);

    expect(rangeLength(empty, PLASMID_LENGTH, 'circular')).toBe(0);
    expect(splitRange(empty, PLASMID_LENGTH)).toEqual([]);
    expect(sliceRange(PLASMID_SEQ, empty, 'circular')).toBe('');
    expect(formatRange(empty, PLASMID_LENGTH, 'circular')).toBe('—');
  });

  it('0 长度在序列两端（0 与 len）都不越界', () => {
    for (const at of [0, PLASMID_LENGTH]) {
      const r = normRange(at, at, PLASMID_LENGTH, 'circular');
      expect(rangeLength(r, PLASMID_LENGTH, 'circular')).toBe(0);
      expect(sliceRange(PLASMID_SEQ, r, 'circular')).toBe('');
    }
  });

  it('0 长度序列（len = 0）所有转换都退化为 0，不产生 NaN', () => {
    expect(normRange(5, 9, 0, 'circular')).toEqual({ start: 0, end: 0 });
    expect(normRange(5, 9, 0, 'linear')).toEqual({ start: 0, end: 0 });
    expect(splitRange({ start: 0, end: 10 }, 0)).toEqual([]);
    expect(sliceRange('', { start: 0, end: 10 }, 'circular')).toBe('');
    expect(wrapIndex(7, 0)).toBe(0);
    expect(fromDisplayBase(7, 0)).toBe(0);
  });
});

describe('QA 坐标边界｜全长选择（整圈）', () => {
  it('circular 整圈 [0, len) 保持整圈，不塌成空区间', () => {
    const full = normRange(0, PLASMID_LENGTH, PLASMID_LENGTH, 'circular');
    expect(full).toEqual({ start: 0, end: PLASMID_LENGTH });
    expect(rangeLength(full, PLASMID_LENGTH, 'circular')).toBe(PLASMID_LENGTH);
    expect(splitRange(full, PLASMID_LENGTH)).toEqual([{ start: 0, end: PLASMID_LENGTH }]);
    expect(sliceRange(PLASMID_SEQ, full, 'circular')).toBe(PLASMID_SEQ);
  });

  it('从任意起点开始的整圈选择长度都等于 len', () => {
    const full = normRange(2000, 2000 + PLASMID_LENGTH, PLASMID_LENGTH, 'circular');
    expect(rangeLength(full, PLASMID_LENGTH, 'circular')).toBe(PLASMID_LENGTH);
    expect(sliceRange(PLASMID_SEQ, full, 'circular')).toBe(
      PLASMID_SEQ.slice(2000) + PLASMID_SEQ.slice(0, 2000),
    );
  });

  it('linear 整圈 = 整条序列且只有一段', () => {
    const full = normRange(0, PLASMID_LENGTH, PLASMID_LENGTH, 'linear');
    expect(splitRange(full, PLASMID_LENGTH)).toHaveLength(1);
    expect(sliceRange(PLASMID_SEQ, full, 'linear')).toBe(PLASMID_SEQ);
  });
});

describe('QA 坐标边界｜跨原点区间的 split / merge', () => {
  /** 4599..4852（1-based 4600..4732 + 1..120），共 253 bp */
  const wrap = { start: 4599, end: 4852 };

  it('splitRange 拆成两段且每段都落在 [0, len)', () => {
    const pieces = splitRange(wrap, PLASMID_LENGTH);
    expect(pieces).toEqual([
      { start: 4599, end: PLASMID_LENGTH },
      { start: 0, end: 120 },
    ]);
    for (const p of pieces) {
      expect(p.start).toBeGreaterThanOrEqual(0);
      expect(p.end).toBeLessThanOrEqual(PLASMID_LENGTH);
      expect(p.start).toBeLessThan(p.end);
    }
    const sum = pieces.reduce((acc, p) => acc + (p.end - p.start), 0);
    expect(sum).toBe(rangeLength(wrap, PLASMID_LENGTH, 'circular'));
    expect(sum).toBe(253);
  });

  it('sliceRange 的跨原点结果 = 尾部拼接头部（merge 正确）', () => {
    const got = sliceRange(PLASMID_SEQ, wrap, 'circular');
    expect(got).toHaveLength(253);
    expect(got).toBe(PLASMID_SEQ.slice(4599) + PLASMID_SEQ.slice(0, 120));
  });

  it('跨原点区间内部插入 10 bp：end 延长，物理长度 +10，仍跨原点', () => {
    const next = shiftFeatureAfterEdit(wrap, 4700, 0, 10, PLASMID_LENGTH, 'circular');
    expect(next).toEqual({ start: 4599, end: 4862 });
    expect(rangeLength(next as { start: number; end: number }, PLASMID_LENGTH, 'circular')).toBe(263);
    const pieces = splitRange(next as { start: number; end: number }, PLASMID_LENGTH);
    expect(pieces).toEqual([
      { start: 4599, end: PLASMID_LENGTH },
      { start: 0, end: 130 },
    ]);
  });

  it('跨原点区间内部删除 100 bp：物理长度 −100，仍跨原点', () => {
    const next = shiftFeatureAfterEdit(wrap, 4700, 100, 0, PLASMID_LENGTH, 'circular');
    expect(next).toEqual({ start: 4599, end: 4752 });
    expect(rangeLength(next as { start: number; end: number }, PLASMID_LENGTH, 'circular')).toBe(153);
    expect(splitRange(next as { start: number; end: number }, PLASMID_LENGTH)).toEqual([
      { start: 4599, end: PLASMID_LENGTH },
      { start: 0, end: 20 },
    ]);
  });

  it('插入量超过剩余空间时 end 不会被写成绕两圈以上', () => {
    const next = shiftFeatureAfterEdit(wrap, 4600, 0, PLASMID_LENGTH, PLASMID_LENGTH, 'circular');
    const r = next as { start: number; end: number };
    expect(r.end - r.start).toBeLessThanOrEqual(PLASMID_LENGTH);
  });

  it('linearize 从跨原点特征起点展开后长度与 rangeLength 一致', () => {
    const len = rangeLength(wrap, PLASMID_LENGTH, 'circular');
    const win = linearize(PLASMID_SEQ, wrap.start, len, 'circular');
    expect(win.seq).toHaveLength(253);
    expect(win.seq).toBe(PLASMID_SEQ.slice(4599) + PLASMID_SEQ.slice(0, 120));
    // toDoc 必须把窗口下标映射回文档坐标（跨原点回绕）
    expect(win.toDoc(0)).toBe(4599);
    expect(win.toDoc(253 - 1)).toBe(119);
    expect(win.fromDoc(0)).toBe(253 - 120);
  });
});

describe('QA 坐标边界｜非法跨度（防御性）', () => {
  it('【QA-07 已修复】跨度超过一圈的区间被裁剪到 [0, len)', () => {
    // splitRange 的契约（§4.4）是「拆成 1~2 段，全部落在 [0, len)」。
    // 现在跨度先夹到一圈（与 rangeLength 一致），起点也强制取模到 [0, len)。
    const pieces = splitRange({ start: 90, end: 210 }, 100);
    for (const p of pieces) {
      expect(p.start).toBeLessThan(100);
      expect(p.end).toBeLessThanOrEqual(100);
    }
  });
});

describe('QA 坐标边界｜GenBank 反向 complement 区间', () => {
  it('complement(821..1120)：区间不受链方向影响，strand = −1', () => {
    const parsed = parseGenBankLocation('complement(821..1120)', PLASMID_LENGTH, 'circular');
    expect(parsed.range).toEqual({ start: 820, end: 1120 });
    expect(parsed.strand).toBe(-1);
    expect(rangeLength(parsed.range, PLASMID_LENGTH, 'circular')).toBe(300);
  });

  it('complement(单碱基)：退化区间保持 1 bp', () => {
    const parsed = parseGenBankLocation('complement(123)', PLASMID_LENGTH, 'circular');
    expect(parsed.range).toEqual({ start: 122, end: 123 });
    expect(parsed.strand).toBe(-1);
    expect(formatGenBankLocation(parsed.range, PLASMID_LENGTH, -1, 'circular')).toBe('complement(123)');
  });

  it('反向 + 跨原点：complement(join(a..len,1..b)) 解析为 end > len', () => {
    const parsed = parseGenBankLocation(
      'complement(join(4600..4732,1..120))',
      PLASMID_LENGTH,
      'circular',
    );
    expect(parsed.range).toEqual({ start: 4599, end: 4852 });
    expect(parsed.strand).toBe(-1);
    expect(rangeLength(parsed.range, PLASMID_LENGTH, 'circular')).toBe(253);
  });

  it('反向 + 跨原点往返：format → parse 回到同一区间与链方向', () => {
    const range = { start: 4599, end: 4852 };
    const loc = formatGenBankLocation(range, PLASMID_LENGTH, -1, 'circular');
    expect(loc).toBe('complement(join(4600..4732,1..120))');
    const back = parseGenBankLocation(loc, PLASMID_LENGTH, 'circular');
    expect(back.range).toEqual(range);
    expect(back.strand).toBe(-1);
  });

  it('反向区间在 linear 拓扑下越界 end 被夹取', () => {
    const loc = formatGenBankLocation({ start: 4700, end: 5000 }, 4732, -1, 'linear');
    const back = parseGenBankLocation(loc, 4732, 'linear');
    expect(back.strand).toBe(-1);
    expect(back.range.end).toBeLessThanOrEqual(4732);
    expect(back.range.start).toBe(4700);
  });

  it('【QA-01 已修复】嵌套在 join 内的 complement（合法 INSDC 写法）被解析', () => {
    // join/order 的子片段现在递归解析，complement 片段参与 min..max 外壳计算；
    // 全为负链时整体 strand = −1。
    expect(
      parseGenBankLocation('join(complement(2000..2010),complement(2500..2510))', PLASMID_LENGTH, 'circular'),
    ).toEqual({ range: { start: 1999, end: 2510 }, strand: -1 });
  });

  it('【QA-01 已修复】order(...) 是合法 INSDC 操作符，不再整条丢弃特征', () => {
    // order(...) 与 join(...) 同构处理：取 min(start)..max(end) 外壳。
    const parsed = parseGenBankLocation('order(1..5,100..110)', PLASMID_LENGTH, 'circular');
    expect(parsed.range).toEqual({ start: 0, end: 110 });
  });
});

describe('QA 坐标边界｜显示坐标 ↔ 内部坐标', () => {
  it('fromDisplayBase 对 0 / 负数 / 超长输入夹取到 [0, len−1]', () => {
    expect(fromDisplayBase(1, PLASMID_LENGTH)).toBe(0);
    expect(fromDisplayBase(4732, PLASMID_LENGTH)).toBe(4731);
    expect(fromDisplayBase(0, PLASMID_LENGTH)).toBe(0);
    expect(fromDisplayBase(-99, PLASMID_LENGTH)).toBe(0);
    expect(fromDisplayBase(PLASMID_LENGTH + 50, PLASMID_LENGTH)).toBe(PLASMID_LENGTH - 1);
  });

  it('toDisplayBase 对越界与负下标按环取模', () => {
    expect(toDisplayBase(0, PLASMID_LENGTH)).toBe(1);
    expect(toDisplayBase(PLASMID_LENGTH, PLASMID_LENGTH)).toBe(1);
    expect(toDisplayBase(-1, PLASMID_LENGTH)).toBe(PLASMID_LENGTH);
    expect(toDisplayBase(PLASMID_LENGTH + 1, PLASMID_LENGTH)).toBe(2);
  });
});

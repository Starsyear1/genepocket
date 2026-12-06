/**
 * QA 补充测试｜编辑联动边界（ARCHITECTURE §5.7、PRD E-01/E-02/E-03）
 *
 * 覆盖既有 edits.spec.ts 未覆盖的空白：
 *   - 在特征内部插入 → 特征被拉长；插入点正好在特征起点 / 终点 → 只有一侧移动
 *   - 一次删除跨越两个特征 → 各自按规则裁剪，不移位错乱
 *   - 跨原点删除：序列长度 / 撤销还原，以及【缺陷 QA-10】特征坐标未随原点旋转
 *   - 20 次编辑 + 20 次撤销的序列/特征完全还原
 */
import { describe, expect, it } from 'vitest';

import { applyDelete, applyInsert, applyPatch, applyReplace, invertPatch } from '../../core/edits';
import { createDocSkeleton, createSourceInfo } from '../../io/naming';
import type { Feature, SequenceDoc } from '../../types';

function makeFeature(id: string, start: number, end: number): Feature {
  return {
    id,
    name: id.toUpperCase(),
    type: 'misc',
    start,
    end,
    strand: 1,
    color: '#123456',
    colorSource: 'user',
    qualifiers: {},
    fromFile: false,
  };
}

function makeSequence(len: number, seed = 777): string {
  let state = seed;
  const chars = 'ACGT';
  let sequence = '';
  for (let i = 0; i < len; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    sequence += chars[(state >>> 30) & 3];
  }
  return sequence;
}

function makeDoc(
  topology: 'linear' | 'circular',
  features: Feature[] = [],
  len = 500,
): SequenceDoc {
  const sequence = makeSequence(len);
  const source = createSourceInfo('doc.gb', 'genbank', len, sequence);
  const doc = createDocSkeleton({ name: 'doc.gb', sequence, topology, source });
  doc.features = features;
  return doc;
}

const shape = (features: readonly Feature[]): Array<[string, number, number]> =>
  features.map((f) => [f.id, f.start, f.end]);

describe('QA 编辑边界｜插入与特征位移', () => {
  const doc = makeDoc('linear', [
    makeFeature('f1', 100, 150),
    makeFeature('f2', 200, 260),
    makeFeature('f3', 400, 450),
  ]);

  it('插入点在特征内部 → 只有 end 变大（特征被拉长）', () => {
    const patch = applyInsert(doc, 120, 'AAA');
    expect(shape(patch.features)).toEqual([
      ['f1', 100, 153],
      ['f2', 203, 263],
      ['f3', 403, 453],
    ]);
    expect(applyPatch(doc, patch).seqLength).toBe(doc.seqLength + 3);
  });

  it('插入点正好在特征起点 → 特征整体右移（插入发生在特征之前）', () => {
    const patch = applyInsert(doc, 100, 'AAA');
    expect(shape(patch.features)).toEqual([
      ['f1', 103, 153],
      ['f2', 203, 263],
      ['f3', 403, 453],
    ]);
  });

  it('插入点正好在特征终点 → 该特征不动，右侧特征右移', () => {
    const patch = applyInsert(doc, 150, 'AAA');
    expect(shape(patch.features)).toEqual([
      ['f1', 100, 150],
      ['f2', 203, 263],
      ['f3', 403, 453],
    ]);
  });

  it('插入空串是 no-op：序列与特征都不变', () => {
    const patch = applyInsert(doc, 300, '');
    expect(shape(patch.features)).toEqual(shape(doc.features));
    expect(applyPatch(doc, patch).sequence).toBe(doc.sequence);
  });

  it('插入位置越界（负 / 超长）被夹到 [0, len]', () => {
    expect(applyInsert(doc, -50, 'A').seqStart).toBe(0);
    expect(applyInsert(doc, 9999, 'A').seqStart).toBe(doc.seqLength);
  });

  it('插入后引物结合区间同步平移（E-01：特征/位点不错位）', () => {
    const withPrimer: SequenceDoc = {
      ...doc,
      primers: [
        {
          id: 'p1',
          name: 'F-primer-201',
          sequence: 'ACGT',
          bindStart: 200,
          bindEnd: 204,
          strand: 1,
          tm: 55,
          color: '#00FF00',
          createdAt: 0,
        },
      ],
    };
    const patch = applyInsert(withPrimer, 100, 'AAAAA');
    expect(patch.primers[0].bindStart).toBe(205);
    expect(patch.primers[0].bindEnd).toBe(209);
  });
});

describe('QA 编辑边界｜删除跨越多条特征', () => {
  const doc = makeDoc('linear', [
    makeFeature('f1', 100, 150),
    makeFeature('f2', 200, 260),
    makeFeature('f3', 400, 450),
  ]);

  it('删除 130..230 跨越两条特征：各自裁剪且不产生负长度', () => {
    const patch = applyDelete(doc, { start: 130, end: 230 });
    expect(patch.seqDeleteCount).toBe(100);
    expect(shape(patch.features)).toEqual([
      ['f1', 100, 130], // 尾部被砍 20
      ['f2', 130, 160], // 头部被砍 70，剩余 30 贴到删除点
      ['f3', 300, 350], // 完全在右侧 → 平移 −100
    ]);
    for (const f of patch.features) {
      expect(f.end).toBeGreaterThan(f.start);
    }
    const next = applyPatch(doc, patch);
    expect(next.seqLength).toBe(400);
    expect(next.sequence).toBe(doc.sequence.slice(0, 130) + doc.sequence.slice(230));
  });

  it('删除区间完全覆盖两条特征 → 两条都被移除，第三条平移', () => {
    const patch = applyDelete(doc, { start: 100, end: 260 });
    expect(shape(patch.features)).toEqual([['f3', 240, 290]]);
  });

  it('删除与特征边界完全重合（100..150）→ 该特征移除', () => {
    expect(shape(applyDelete(doc, { start: 100, end: 150 }).features)).toEqual([
      ['f2', 150, 210],
      ['f3', 350, 400],
    ]);
  });

  it('替换为更长的串：总长度 = 原长 − 选区长 + 新串长', () => {
    const patch = applyReplace(doc, { start: 100, end: 150 }, 'G'.repeat(80));
    const next = applyPatch(doc, patch);
    expect(next.seqLength).toBe(doc.seqLength - 50 + 80);
    expect(next.sequence.slice(100, 180)).toBe('G'.repeat(80));
  });

  it('删除 0 长度区间是 no-op', () => {
    const patch = applyDelete(doc, { start: 120, end: 120 });
    expect(patch.seqDeleteCount).toBe(0);
    expect(shape(patch.features)).toEqual(shape(doc.features));
    expect(applyPatch(doc, patch).sequence).toBe(doc.sequence);
  });

  it('引物被删除区间部分覆盖 → 整条移除（半条引物无意义）', () => {
    const withPrimer: SequenceDoc = {
      ...doc,
      primers: [
        {
          id: 'p1',
          name: 'P1',
          sequence: 'ACGT',
          bindStart: 140,
          bindEnd: 160,
          strand: 1,
          tm: 55,
          color: '#00FF00',
          createdAt: 0,
        },
        {
          id: 'p2',
          name: 'P2',
          sequence: 'ACGT',
          bindStart: 300,
          bindEnd: 320,
          strand: 1,
          tm: 55,
          color: '#00FF00',
          createdAt: 0,
        },
      ],
    };
    const patch = applyDelete(withPrimer, { start: 150, end: 200 });
    expect(patch.primers.map((p) => p.id)).toEqual(['p2']);
    expect(patch.primers[0].bindStart).toBe(250);
  });
});

describe('QA 编辑边界｜环状跨原点删除', () => {
  const LEN = 4732;
  const doc = makeDoc('circular', [makeFeature('mid', 100, 200), makeFeature('w', 4600, 4800)], LEN);

  it('删除跨原点区间 4700..4764 后长度正确，序列从删除终点重新起算', () => {
    const patch = applyDelete(doc, { start: 4700, end: LEN + 32 });
    expect(patch.seqDeleteCount).toBe(64);
    const next = applyPatch(doc, patch);
    expect(next.seqLength).toBe(LEN - 64);
    // 与既有实现一致：保留段为原 [32, 4700)
    expect(next.sequence).toBe(doc.sequence.slice(32, 4700));
  });

  it('跨原点删除的撤销至少能恢复长度与序列内容（环状等价）', () => {
    const patch = applyDelete(doc, { start: 4700, end: LEN + 32 });
    const next = applyPatch(doc, patch);
    const back = applyPatch(next, invertPatch(patch, doc));
    expect(back.seqLength).toBe(doc.seqLength);
    // 环状等价：恢复后的序列应是原序列的某个旋转
    expect(`${back.sequence}${back.sequence}`.includes(doc.sequence)).toBe(true);
  });

  it('【QA-11 已修复】跨原点删除后撤销逐字符回到初始序列（E-03）', () => {
    // 修复方式：patch 记录 originShift；invertPatch 对跨原点编辑退化为「整环替换」，
    // 撤销后序列逐字符等于初始值（不再只是旋转等价）。
    const patch = applyDelete(doc, { start: 4700, end: LEN + 32 });
    expect(patch.originShift).toBe(32);
    const next = applyPatch(doc, patch);
    const back = applyPatch(next, invertPatch(patch, doc));
    expect(back.sequence).toBe(doc.sequence);
    expect(back.seqLength).toBe(doc.seqLength);
    // 特征也回到初始坐标
    expect(shape(back.features)).toEqual(shape(doc.features));
  });

  it('【QA-10 已修复】跨原点删除后特征坐标随原点旋转一起平移', () => {
    // 原点前移 originShift = 32（删除终点 4700+64-4732）；特征坐标统一减 32。
    // - mid 100..200  → 68..168（完全在保留弧内）
    // - w   4600..4800 → 剩余 136 bp = 100（[4600,4700)）+ 36（[0,32) 段）→ 跨原点 [4568, 4704)
    //   （注：原 QA 期望 4632 少了 36 bp，漏算了 w 跨过 0 点那一截；按「剩余部分」口径应为 4704）
    const patch = applyDelete(doc, { start: 4700, end: LEN + 32 });
    const next = applyPatch(doc, patch);
    expect(shape(next.features)).toEqual([
      ['mid', 68, 168],
      ['w', 4568, 4704],
    ]);
    expect(next.features[1].end - next.features[1].start).toBe(doc.features[1].end - doc.features[1].start - 64);
    // 用序列内容交叉验证：特征区间取出的子串必须与删除前一致
    expect(next.sequence.slice(68, 168)).toBe(doc.sequence.slice(100, 200));
    expect(next.sequence.slice(4568, 4668)).toBe(doc.sequence.slice(4600, 4700));
  });
});

describe('QA 编辑边界｜撤销 / 重做闭环（E-03）', () => {
  it('20 次编辑（插入/替换/删除交替）后逐步撤销 20 次，序列与特征逐字符还原', () => {
    const original = makeDoc('linear', [makeFeature('a', 50, 80), makeFeature('b', 200, 240)]);
    const steps: Array<{ patch: ReturnType<typeof applyInsert>; before: SequenceDoc }> = [];
    let doc = original;
    for (let i = 0; i < 20; i += 1) {
      const before = doc;
      const patch =
        i % 3 === 0
          ? applyInsert(doc, 20 + i, 'ACG')
          : i % 3 === 1
            ? applyReplace(doc, { start: 30 + i, end: 34 + i }, 'TT')
            : applyDelete(doc, { start: 40 + i, end: 44 + i });
      steps.push({ patch, before });
      doc = applyPatch(doc, patch);
    }
    expect(doc.sequence).not.toBe(original.sequence);

    for (let i = steps.length - 1; i >= 0; i -= 1) {
      doc = applyPatch(doc, invertPatch(steps[i].patch, steps[i].before));
    }
    expect(doc.sequence).toBe(original.sequence);
    expect(doc.seqLength).toBe(original.seqLength);
    expect(shape(doc.features)).toEqual(shape(original.features));
  });

  it('单步撤销后重做回到最终状态', () => {
    const original = makeDoc('linear', [makeFeature('a', 50, 80)]);
    const patch = applyInsert(original, 60, 'GGGG');
    const afterInsert = applyPatch(original, patch);
    const undone = applyPatch(afterInsert, invertPatch(patch, original));
    expect(undone.sequence).toBe(original.sequence);
    const redone = applyPatch(undone, patch);
    expect(redone.sequence).toBe(afterInsert.sequence);
    expect(shape(redone.features)).toEqual(shape(afterInsert.features));
  });
});

import { describe, expect, it } from 'vitest';

import { applyDelete, applyInsert, applyPatch, applyReplace, invertPatch } from '../core/edits';
import { rangeLength } from '../core/coords';
import type { Feature, Primer, SequenceDoc } from '../types';
import { PLASMID_LENGTH, PLASMID_SEQ } from './fixtures';

function makeDoc(overrides: Partial<SequenceDoc> = {}): SequenceDoc {
  return {
    id: 'doc-1',
    name: 'pTEST.gb',
    sequence: PLASMID_SEQ,
    seqLength: PLASMID_SEQ.length,
    topology: 'circular',
    features: [],
    primers: [],
    notes: {},
    source: {
      format: 'genbank',
      fileName: 'pTEST.gb',
      mime: 'chemical/seq-na-genbank',
      importedAt: 0,
      blobKey: 'doc-1:genbank',
      byteSize: 0,
      fnv1a: '00000000',
    },
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: 0,
    dirty: false,
    schemaVersion: 1,
    ...overrides,
  };
}

function feature(id: string, start: number, end: number, strand: 1 | -1 = 1): Feature {
  return {
    id,
    name: id,
    type: 'misc',
    start,
    end,
    strand,
    color: '#6B7280',
    colorSource: 'default',
    qualifiers: {},
    fromFile: false,
  };
}

function primer(id: string, bindStart: number, bindEnd: number): Primer {
  return {
    id,
    name: id,
    sequence: PLASMID_SEQ.slice(bindStart, bindEnd),
    bindStart,
    bindEnd,
    strand: 1,
    tm: null,
    color: '#C2410C',
    createdAt: 0,
  };
}

describe('applyInsert', () => {
  it('序列插入 3 bp，左侧特征不动，右侧特征右移', () => {
    const doc = makeDoc({ features: [feature('left', 100, 200), feature('right', 400, 500)] });
    const patch = applyInsert(doc, 300, 'AAA');
    const next = applyPatch(doc, patch);

    expect(next.seqLength).toBe(PLASMID_LENGTH + 3);
    expect(next.sequence.slice(300, 303)).toBe('AAA');
    expect(next.features[0]).toMatchObject({ start: 100, end: 200 });
    expect(next.features[1]).toMatchObject({ start: 403, end: 503 });
    expect(next.dirty).toBe(true);
  });

  it('插入点落在特征内部 → 特征被拉长', () => {
    const doc = makeDoc({ features: [feature('mid', 200, 400)] });
    const next = applyPatch(doc, applyInsert(doc, 300, 'GGGGG'));
    expect(next.features[0]).toMatchObject({ start: 200, end: 405 });
  });
});

describe('applyReplace / applyDelete', () => {
  it('替换等长片段：长度不变，内容替换', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, applyReplace(doc, { start: 100, end: 110 }, 'AAAAAAAAAA'));
    expect(next.seqLength).toBe(PLASMID_LENGTH);
    expect(next.sequence.slice(100, 110)).toBe('AAAAAAAAAA');
  });

  it('删除 100 bp 会把完全覆盖的特征移除', () => {
    const doc = makeDoc({ features: [feature('inside', 150, 200), feature('after', 400, 500)] });
    const next = applyPatch(doc, applyDelete(doc, { start: 100, end: 300 }));
    expect(next.features).toHaveLength(1);
    expect(next.features[0]).toMatchObject({ start: 200, end: 300 });
    expect(next.seqLength).toBe(PLASMID_LENGTH - 200);
  });

  it('引物被部分删除时直接移除（半条引物无意义）', () => {
    const doc = makeDoc({ primers: [primer('F', 100, 120), primer('R2', 400, 420)] });
    const next = applyPatch(doc, applyDelete(doc, { start: 110, end: 130 }));
    expect(next.primers.map((p) => p.id)).toEqual(['R2']);
  });

  it('环状跨原点删除', () => {
    const doc = makeDoc();
    const next = applyPatch(doc, applyDelete(doc, { start: 4700, end: PLASMID_LENGTH + 32 }));
    expect(next.seqLength).toBe(PLASMID_LENGTH - 64);
    // 剩余序列 = 原 [32, 4700)
    expect(next.sequence).toBe(PLASMID_SEQ.slice(32, 4700));
  });
});

describe('invertPatch（撤销）', () => {
  it('插入后撤销回到原序列', () => {
    const doc = makeDoc();
    const patch = applyInsert(doc, 500, 'ACGTACGT');
    const after = applyPatch(doc, patch);
    const undo = invertPatch(patch, doc);
    const back = applyPatch(after, undo);
    expect(back.sequence).toBe(doc.sequence);
    expect(back.seqLength).toBe(doc.seqLength);
  });

  it('删除后撤销恢复序列与特征', () => {
    const doc = makeDoc({ features: [feature('f1', 100, 200)] });
    const patch = applyDelete(doc, { start: 150, end: 250 });
    const after = applyPatch(doc, patch);
    const back = applyPatch(after, invertPatch(patch, doc));
    expect(back.sequence).toBe(doc.sequence);
    expect(back.features).toHaveLength(1);
    expect(back.features[0]).toMatchObject({ start: 100, end: 200 });
  });

  it('连续 20 次编辑 + 20 次撤销回到初始（序列逐字符相等）', () => {
    let doc = makeDoc();
    const undoStack: Array<{ patch: ReturnType<typeof applyInsert>; snapshot: SequenceDoc }> = [];
    for (let i = 0; i < 20; i += 1) {
      const patch = applyInsert(doc, 1000 + i, 'ACGT');
      undoStack.push({ patch, snapshot: doc });
      doc = applyPatch(doc, patch);
    }
    expect(doc.seqLength).toBe(PLASMID_LENGTH + 80);
    for (let i = undoStack.length - 1; i >= 0; i -= 1) {
      doc = applyPatch(doc, invertPatch(undoStack[i].patch, undoStack[i].snapshot));
    }
    expect(doc.sequence).toBe(PLASMID_SEQ);
  });
});

describe('applyPatch 是纯函数', () => {
  it('不修改传入的文档对象', () => {
    const doc = makeDoc({ features: [feature('f1', 100, 200)] });
    const before = doc.sequence;
    const beforeLen = doc.features.length;
    applyPatch(doc, applyInsert(doc, 10, 'TTT'));
    expect(doc.sequence).toBe(before);
    expect(doc.features.length).toBe(beforeLen);
    expect(doc.seqLength).toBe(before.length);
  });

  it('rangeLength 与 patch 的删除数一致（环状）', () => {
    const doc = makeDoc();
    const patch = applyDelete(doc, { start: 4700, end: PLASMID_LENGTH + 32 });
    expect(patch.seqDeleteCount).toBe(
      rangeLength({ start: 4700, end: PLASMID_LENGTH + 32 }, PLASMID_LENGTH, 'circular'),
    );
  });
});

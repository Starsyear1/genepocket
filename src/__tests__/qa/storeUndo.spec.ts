/**
 * QA 补充测试｜撤销栈与导入集成（PRD E-03 / F-05 / F-06）
 *
 * 用 fake-indexeddb 在 Node 里跑真实存储语义：
 *   - 导入真实演示文件 → 编辑 → 撤销回到导入时的序列（E-03）
 *   - 撤销栈不设上限（修改历史写入缓存文件，可任意回溯）
 *   - 撤销栈挂在 store 上（切 Tab / 关弹层不丢，E-03）
 */
import 'fake-indexeddb/auto';

import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it } from 'vitest';

import { applyInsert } from '../../core/edits';
import { useDocStore } from '../../store/docStore';
import { clearHistoryCache, flushHistory, loadHistoryCache } from '../../store/historyCache';

const SAMPLE_BYTES = new Uint8Array(readFileSync('sample/pGP-EGFP.gb'));

async function importSample(): Promise<string> {
  const outcome = await useDocStore.getState().importBytes(SAMPLE_BYTES, 'pGP-EGFP.gb');
  expect(outcome.kind).toBe('doc');
  const doc = useDocStore.getState().current;
  expect(doc).not.toBeNull();
  return doc?.sequence ?? '';
}

describe('QA 撤销栈｜导入 + 编辑 + 撤销（E-03）', () => {
  beforeEach(() => {
    useDocStore.setState({ current: null, undoStack: [], redoStack: [], status: 'ready' });
  });

  it('演示文件可导入，且特征 / 引物写入文档', async () => {
    const seq = await importSample();
    expect(seq).toHaveLength(4732);
    const doc = useDocStore.getState().current;
    expect(doc?.topology).toBe('circular');
    expect(doc?.features.length).toBeGreaterThan(0);
    expect(doc?.primers.length).toBeGreaterThan(0);
  });

  it('连续 20 次编辑后逐步撤销，序列逐字符回到导入值', async () => {
    const original = await importSample();
    const store = useDocStore.getState();
    for (let i = 0; i < 20; i += 1) {
      const current = useDocStore.getState().current;
      expect(current).not.toBeNull();
      store.commit(applyInsert(current as NonNullable<typeof current>, 100 + i, 'ACGT'));
    }
    const edited = useDocStore.getState().current;
    expect(edited?.sequence).not.toBe(original);
    expect(useDocStore.getState().undoStack).toHaveLength(20);

    for (let i = 0; i < 20; i += 1) {
      useDocStore.getState().undo();
    }
    const restored = useDocStore.getState().current;
    expect(restored?.sequence).toBe(original);
    expect(restored?.seqLength).toBe(4732);
    expect(useDocStore.getState().undoStack).toHaveLength(0);
  });

  it('重做可回到最终状态', async () => {
    await importSample();
    const store = useDocStore.getState();
    const before = useDocStore.getState().current as NonNullable<ReturnType<typeof useDocStore.getState>['current']>;
    store.commit(applyInsert(before, 200, 'TTTT'));
    const afterEdit = useDocStore.getState().current?.sequence;
    useDocStore.getState().undo();
    useDocStore.getState().redo();
    expect(useDocStore.getState().current?.sequence).toBe(afterEdit);
  });

  it('修改历史不设上限，全部可逐级撤销回导入状态', async () => {
    const original = await importSample();
    const total = 50;
    for (let i = 0; i < total; i += 1) {
      const current = useDocStore.getState().current;
      useDocStore.getState().commit(applyInsert(current as NonNullable<typeof current>, 50, 'A'));
    }
    expect(useDocStore.getState().undoStack).toHaveLength(total);
    for (let i = 0; i < total; i += 1) {
      useDocStore.getState().undo();
    }
    expect(useDocStore.getState().current?.sequence).toBe(original);
    expect(useDocStore.getState().undoStack).toHaveLength(0);
  });

  it('修改历史写入缓存，可按 editSeq 恢复；版本不一致时丢弃', async () => {
    await importSample();
    const before = useDocStore.getState().current as NonNullable<
      ReturnType<typeof useDocStore.getState>['current']
    >;
    useDocStore.getState().commit(applyInsert(before, 120, 'GG'));
    const doc = useDocStore.getState().current as NonNullable<
      ReturnType<typeof useDocStore.getState>['current']
    >;
    await flushHistory();
    const loaded = await loadHistoryCache(doc.id, doc.editSeq ?? 0);
    expect(loaded.undo).toHaveLength(1);
    const stale = await loadHistoryCache(doc.id, (doc.editSeq ?? 0) + 1);
    expect(stale.undo).toHaveLength(0);
    await clearHistoryCache(doc.id);
  });

  it('新增特征 / 引物也进入撤销栈，撤销后从文档消失（AN-01 / PR-04）', async () => {
    await importSample();
    const beforeCount = useDocStore.getState().current?.features.length ?? 0;
    useDocStore.getState().addFeature({
      name: 'QA-feature',
      type: 'misc',
      start: 500,
      end: 600,
      strand: 1,
      color: '#123456',
      colorSource: 'user',
      qualifiers: {},
      fromFile: false,
    });
    expect(useDocStore.getState().current?.features.length).toBe(beforeCount + 1);
    useDocStore.getState().undo();
    expect(useDocStore.getState().current?.features.length).toBe(beforeCount);
  });
});

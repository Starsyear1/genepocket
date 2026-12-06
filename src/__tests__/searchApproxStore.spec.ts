/**
 * 搜索增强｜六种复制形式 + 允许错配 + 更新日志搜索的 store 级验证
 */
import 'fake-indexeddb/auto';

import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it } from 'vitest';

import { useDocStore } from '../store/docStore';
import { useUiStore } from '../store/uiStore';

const SAMPLE_BYTES = new Uint8Array(readFileSync('sample/pGP-EGFP.gb'));

async function openSample(): Promise<string> {
  useDocStore.setState({ current: null, undoStack: [], redoStack: [], status: 'ready' });
  const outcome = await useDocStore.getState().importBytes(SAMPLE_BYTES, 'pGP-EGFP.gb');
  expect(outcome.kind).toBe('doc');
  return useDocStore.getState().current?.sequence ?? '';
}

describe('搜索增强｜六种复制形式与错配', () => {
  beforeEach(() => {
    useUiStore.getState().closeSearch();
  });

  it('粘贴 AA 序列（含 *）自动切到氨基酸模式', async () => {
    await openSample();
    useUiStore.getState().openSearch();
    useUiStore.getState().setSearchQuery('MKT*');
    expect(useUiStore.getState().search.mode).toBe('aa');
  });

  it('允许 1 个错配时能命中 1 个碱基不同的查询', async () => {
    const seq = await openSample();
    expect(seq.toUpperCase().includes('GAATTC')).toBe(true);
    useUiStore.getState().openSearch();
    useUiStore.getState().setSearchMaxMismatch(1);
    useUiStore.getState().setSearchQuery('GAAATA');
    const state = useUiStore.getState().search;
    expect(state.maxMismatch).toBe(1);
    expect(state.hits.length).toBeGreaterThan(0);
    expect(state.hitMismatches.length).toBe(state.hits.length);
    expect(state.hitMismatches[0].length).toBeGreaterThan(0);
    expect(useUiStore.getState().mismatchBases).toEqual(state.hitMismatches[0]);
  });

  it('切换错配数会重算命中；关闭搜索清空错配高亮', async () => {
    await openSample();
    useUiStore.getState().openSearch();
    // GAATTC 在 640（0-based）；GAAATC 与它差 1 个碱基，0 错配时不应命中
    useUiStore.getState().setSearchQuery('GAAATC');
    const exact = useUiStore.getState().search.hits;
    expect(exact.some((hit) => Math.abs(hit - 640) < 6)).toBe(false);
    useUiStore.getState().setSearchMaxMismatch(1);
    const approx = useUiStore.getState().search.hits;
    expect(approx.some((hit) => Math.abs(hit - 640) < 6)).toBe(true);
    useUiStore.getState().closeSearch();
    expect(useUiStore.getState().mismatchBases).toEqual([]);
  });
});

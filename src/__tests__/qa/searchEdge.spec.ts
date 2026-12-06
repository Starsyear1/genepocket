/**
 * QA 补充测试｜搜索命中（PRD E-04）
 *
 * 搜索状态在 uiStore 里（纯函数 computeHits + stepSearch），可在 Node 中直接验证：
 *   - 全部命中同时存在（不只是当前一个）
 *   - 「3/17」式计数可达
 *   - 上一个/下一个可循环
 *   - 无命中 / 空查询不崩
 *   - 20 kb 序列搜索 ≤ 300 ms（E-04 性能红线）
 */
import 'fake-indexeddb/auto';

import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it } from 'vitest';

import { nowMs } from '../../core/format';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';

const SAMPLE_BYTES = new Uint8Array(readFileSync('sample/pGP-EGFP.gb'));

async function openSample(): Promise<string> {
  useDocStore.setState({ current: null, undoStack: [], redoStack: [], status: 'ready' });
  const outcome = await useDocStore.getState().importBytes(SAMPLE_BYTES, 'pGP-EGFP.gb');
  expect(outcome.kind).toBe('doc');
  return useDocStore.getState().current?.sequence ?? '';
}

const search = (query: string): number[] => {
  useUiStore.getState().setSearchQuery(query);
  return useUiStore.getState().search.hits;
};

describe('QA 搜索｜命中与计数（E-04）', () => {
  beforeEach(() => {
    useUiStore.getState().closeSearch();
  });

  it('唯一命中：GAATTC 在演示质粒上只有 1 处（1-based 641）', async () => {
    await openSample();
    const hits = search('GAATTC');
    expect(hits).toHaveLength(1);
    expect(hits[0] + 1).toBe(641);
    expect(useUiStore.getState().search.activeIndex).toBe(0);
  });

  it('全部命中同时保留（不是只留当前一个）', async () => {
    await openSample();
    const hits = search('GGTCTC'); // BsaI：正链 2 处 + 反向互补链 1 处
    expect(hits.length).toBe(3);
    expect(hits).toEqual([...hits].sort((a, b) => a - b));
  });

  it('命中可循环跳转（上一个 / 下一个）', async () => {
    await openSample();
    const hits = search('GAATTC');
    expect(hits.length).toBe(1);
    useUiStore.getState().stepSearch(1);
    expect(useUiStore.getState().search.activeIndex).toBe(0);
    useUiStore.getState().stepSearch(-1);
    expect(useUiStore.getState().search.activeIndex).toBe(0);

    search('GGTCTC');
    useUiStore.getState().stepSearch(1);
    expect(useUiStore.getState().search.activeIndex).toBe(1);
    useUiStore.getState().stepSearch(1);
    expect(useUiStore.getState().search.activeIndex).toBe(2);
    useUiStore.getState().stepSearch(1);
    expect(useUiStore.getState().search.activeIndex).toBe(0);
    useUiStore.getState().stepSearch(-1);
    expect(useUiStore.getState().search.activeIndex).toBe(2);
  });

  it('无命中：hits 为空且跳转不越界（UI 显示「未找到」）', async () => {
    await openSample();
    expect(search('NO-SUCH-SEQUENCE')).toEqual([]);
    useUiStore.getState().stepSearch(1);
    expect(useUiStore.getState().search.activeIndex).toBe(0);
  });

  it('空查询 → 0 命中；关闭搜索会清空高亮', async () => {
    await openSample();
    expect(search('   ')).toEqual([]);
    search('GGTCTC');
    useUiStore.getState().closeSearch();
    const state = useUiStore.getState().search;
    expect(state.open).toBe(false);
    expect(state.query).toBe('');
    expect(state.hits).toEqual([]);
  });

  it('大小写不敏感：小写查询与大写查询命中数一致', async () => {
    await openSample();
    const upper = search('GGTCTC');
    const lower = search('ggtctc');
    expect(lower).toEqual(upper);
  });

  it('20 kb 序列搜索 ≤ 300 ms（E-04 红线）', async () => {
    const big = await openSample();
    const long = `${big}${big}${big}${big}A`.slice(0, 20_000);
    useDocStore.setState({
      current: { ...(useDocStore.getState().current as NonNullable<ReturnType<typeof useDocStore.getState>['current']>), sequence: long, seqLength: long.length },
    });
    const t0 = nowMs();
    search('GAATTC');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 20 kb 搜索 ${Math.round(elapsed)} ms`);
    expect(elapsed).toBeLessThan(300);
  });
});

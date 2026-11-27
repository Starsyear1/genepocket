/**
 * 行虚拟化窗口计算（ARCHITECTURE §6.2）。
 *
 * 纯函数 `computeVirtualWindow` 可单测；`useVirtualWindow` 只是把 scrollTop 传进去。
 * 每屏渲染行数 = 可见行 + 2×overscan，DOM 节点数恒定。
 */
import { useMemo } from 'react';

export interface VirtualWindowInput {
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  totalCount: number;
  /** 上下各多渲染几行，默认 2 */
  overscan?: number;
}

export interface VirtualWindow {
  firstVisible: number;
  renderFrom: number;
  renderTo: number;
  visibleCount: number;
  /** 内容总高 */
  totalHeight: number;
  /** 渲染区顶部偏移（translateY 用） */
  offsetY: number;
}

/** 纯计算：scrollTop → 可见区间 */
export function computeVirtualWindow(input: VirtualWindowInput): VirtualWindow {
  const rowHeight = Math.max(1, input.rowHeight);
  const overscan = Math.max(0, input.overscan ?? 2);
  const totalCount = Math.max(0, input.totalCount);

  const visibleCount = Math.max(1, Math.ceil(input.viewportHeight / rowHeight) + 1);
  const rawFirst = Math.floor(Math.max(0, input.scrollTop) / rowHeight);
  const firstVisible = Math.min(Math.max(0, rawFirst), Math.max(0, totalCount - 1));

  const renderFrom = Math.max(0, firstVisible - overscan);
  const renderTo = Math.min(totalCount, firstVisible + visibleCount + overscan);

  return {
    firstVisible,
    renderFrom,
    renderTo,
    visibleCount,
    totalHeight: totalCount * rowHeight,
    offsetY: renderFrom * rowHeight,
  };
}

export interface VariableVirtualWindowInput {
  scrollTop: number;
  viewportHeight: number;
  /** 行偏移前缀和，长度 = totalCount + 1 */
  rowOffsets: readonly number[];
  /** 上下各多渲染几行，默认 2 */
  overscan?: number;
}

/** 变高行虚拟窗口：二分查找首行，再向后累计到覆盖视口 */
export function computeVariableVirtualWindow(
  input: VariableVirtualWindowInput,
): VirtualWindow {
  const offsets = input.rowOffsets;
  const totalCount = Math.max(0, offsets.length - 1);
  const overscan = Math.max(0, input.overscan ?? 2);
  if (totalCount === 0) {
    return {
      firstVisible: 0,
      renderFrom: 0,
      renderTo: 0,
      visibleCount: 0,
      totalHeight: 0,
      offsetY: 0,
    };
  }
  // 最大 i 使 offsets[i] <= scrollTop
  let lo = 0;
  let hi = totalCount;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (offsets[mid] <= input.scrollTop) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const firstVisible = Math.min(Math.max(0, lo), totalCount - 1);
  const endY = input.scrollTop + Math.max(1, input.viewportHeight);
  let lastVisible = firstVisible;
  while (lastVisible < totalCount - 1 && offsets[lastVisible + 1] < endY) {
    lastVisible += 1;
  }
  const renderFrom = Math.max(0, firstVisible - overscan);
  const renderTo = Math.min(totalCount, lastVisible + 1 + overscan);
  return {
    firstVisible,
    renderFrom,
    renderTo,
    visibleCount: Math.max(1, lastVisible - firstVisible + 1),
    totalHeight: offsets[totalCount],
    offsetY: offsets[renderFrom],
  };
}

/** React 版：只在输入变化时重算 */
export function useVirtualWindow(input: VirtualWindowInput): VirtualWindow {
  const { scrollTop, viewportHeight, rowHeight, totalCount, overscan } = input;
  return useMemo(
    () => computeVirtualWindow({ scrollTop, viewportHeight, rowHeight, totalCount, overscan }),
    [scrollTop, viewportHeight, rowHeight, totalCount, overscan],
  );
}

export default useVirtualWindow;

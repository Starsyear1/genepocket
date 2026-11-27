/**
 * 通用定高虚拟列表（酶列表 / 差异列表 / 记录选择 / 最近文件复用）。
 *
 * 与序列视图同一套窗口算法（useVirtualWindow），因此 >500 项也能 55 fps。
 */
import Box from '@mui/material/Box';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { useVirtualWindow } from '../hooks/useVirtualWindow';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface VirtualListProps<T> {
  items: readonly T[];
  rowHeight: number;
  renderRow: (item: T, index: number) => ReactNode;
  keyOf: (item: T, index: number) => string;
  /** 容器高度（px 或 CSS 值）；不传则撑满父容器 */
  height?: number | string;
  overscan?: number;
  /** 空态内容 */
  empty?: ReactNode;
  onScrollTopChange?: (scrollTop: number) => void;
}

/** 定高虚拟列表 */
export function VirtualList<T>(props: VirtualListProps<T>): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (el === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      setViewportHeight(el.clientHeight);
    });
    observer.observe(el);
    setViewportHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);

  const total = props.items.length;
  const window_ = useVirtualWindow({
    scrollTop,
    viewportHeight: viewportHeight > 0 ? viewportHeight : props.rowHeight * 8,
    rowHeight: props.rowHeight,
    totalCount: total,
    overscan: props.overscan ?? 2,
  });

  if (total === 0 && props.empty !== undefined) {
    return <Box sx={{ height: props.height ?? '100%' }}>{props.empty}</Box>;
  }

  const visible: ReactNode[] = [];
  for (let index = window_.renderFrom; index < window_.renderTo; index += 1) {
    const item = props.items[index];
    if (item === undefined) {
      continue;
    }
    visible.push(
      <Box
        key={props.keyOf(item, index)}
        sx={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: props.rowHeight,
          transform: `translateY(${index * props.rowHeight}px)`,
        }}
      >
        {props.renderRow(item, index)}
      </Box>,
    );
  }

  return (
    <Box
      ref={containerRef}
      className="gp-thin-scrollbar"
      onScroll={(event) => {
        const next = event.currentTarget.scrollTop;
        setScrollTop(next);
        props.onScrollTopChange?.(next);
      }}
      sx={{
        height: props.height ?? '100%',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        position: 'relative',
        bgcolor: tokens.bg.surface,
      }}
    >
      <Box sx={{ height: window_.totalHeight, position: 'relative' }}>{visible}</Box>
    </Box>
  );
}

export default VirtualList;

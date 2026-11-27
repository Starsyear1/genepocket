/**
 * 选区渲染 + 两端蓝色竖线 / 圆形蓝色拖拽手柄（GenePad 1:1）。
 *
 * 橙黄高亮（gpPalette.selection，#F6C98A）覆盖正向链与反向链两条：
 * 由调用方按「每行选区子区间」算出 fillRects，这里统一画在 zIndex 0（碱基之下），
 * 因此文字保持深色可读；两端蓝色竖线 + 圆手柄画在 zIndex 3（碱基之上）。
 *
 * 依赖：SeqVirtualList 的碱基行容器设 zIndex:1，本组件外层容器 zIndex 保持 auto，
 * 于是 0(橙黄) < 1(碱基) < 2(选区内拖拽热区) < 3(蓝手柄) 在同一个 stacking context 内排序。
 *
 * 触摸命中纪律（历史 bug：分界线拉不动）：
 * 手柄热区高度必须覆盖整条蓝色竖线——旧实现把 44px 热区按「线高居中」摆放，
 * 线高 > 44px 时热区整体偏到行的下半部分，按在线条上半段（碱基旁）完全没反应。
 * 现在热区从行顶开始、高度 = max(44, 线高)，竖线从热区顶部向下画。
 */
import Box from '@mui/material/Box';
import type { PointerEvent as ReactPointerEvent } from 'react';

import type { Range } from '../../types';
import type { SeqMetrics } from './seqMetrics';

export interface GpFillRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SelectionOverlayProps {
  range: Range;
  metrics: SeqMetrics;
  seqLength: number;
  handleColor: string;
  /** 返回某碱基在坐标系中的位置（多行/单行模式不同） */
  posOf: (base: number) => { x: number; y: number };
  onHandleDown: (handle: 'start' | 'end', event: ReactPointerEvent<HTMLDivElement>) => void;
  /**
   * 选区内「拖拽热区」按下：热区带 touch-action:none，
   * 手指在选区上直接上下拉 = 边滚动边延长选区（不会退化成纯滚动）。
   */
  onBandDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** 单行模式下手柄高度（默认跟随行高） */
  handleHeight?: number;
  /** 橙黄选区高亮矩形（在碱基之下），每行一段 */
  fillRects?: readonly GpFillRect[];
  /** 橙黄高亮色（gpPalette.selection） */
  fillColor?: string;
  /** 选区内拖拽热区（覆盖双链碱基行，不含引物/刻度，避免挡住引物点击） */
  bandRects?: readonly GpFillRect[];
}

const HIT = 44;

/** 选区高亮 + 手柄 */
export function SelectionOverlay(props: SelectionOverlayProps): JSX.Element {
  const { range, metrics, handleColor } = props;
  const startBase = Math.max(0, Math.min(range.start, props.seqLength - 1));
  const endBase = Math.max(0, Math.min(range.end - 1, props.seqLength - 1));
  const startPos = props.posOf(startBase);
  const endPos = props.posOf(endBase);
  const height = props.handleHeight ?? Math.max(18, metrics.lineHeight - 2);
  // 热区纵向覆盖整条竖线（至少 44px 手指友好），线从热区顶部往下画
  const hitHeight = Math.max(HIT, height);

  return (
    <Box sx={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {/* 橙黄高亮：覆盖正向链 + 刻度 + 反向链，画在碱基之下 */}
      {(props.fillRects ?? []).map((rect, index) => (
        <Box
          key={`fill-${index}`}
          sx={{
            position: 'absolute',
            left: rect.x,
            top: rect.y,
            width: rect.w,
            height: rect.h,
            bgcolor: props.fillColor ?? 'transparent',
            zIndex: 0,
            borderRadius: '2px',
          }}
        />
      ))}

      {/* 选区内拖拽热区：touch-action:none → 手指按在这里始终归选区系统处理，
          上下拖 = 边滚动边把选区延长到手指所在碱基（可跨行框选到引物） */}
      {props.onBandDown !== undefined &&
        (props.bandRects ?? []).map((rect, index) => (
          <Box
            key={`band-${index}`}
            onPointerDown={props.onBandDown}
            sx={{
              position: 'absolute',
              left: rect.x,
              top: rect.y,
              width: rect.w,
              height: rect.h,
              zIndex: 2,
              pointerEvents: 'auto',
              touchAction: 'none',
              cursor: 'text',
            }}
          />
        ))}

      {/* 起手：蓝色竖线 + 蓝色拖拽手柄（热区覆盖竖线全长） */}
      <Box
        onPointerDown={(event) => props.onHandleDown('start', event)}
        role="slider"
        aria-label="selection start"
        aria-valuenow={startBase + 1}
        sx={{
          position: 'absolute',
          zIndex: 3,
          left: startPos.x - HIT / 2,
          top: startPos.y,
          width: HIT,
          height: hitHeight,
          pointerEvents: 'auto',
          touchAction: 'none',
          cursor: 'ew-resize',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            left: HIT / 2 - 1,
            top: 0,
            width: 2,
            height,
            bgcolor: handleColor,
            borderRadius: 1,
          }}
        />
      </Box>

      {/* 收手 */}
      <Box
        onPointerDown={(event) => props.onHandleDown('end', event)}
        role="slider"
        aria-label="selection end"
        aria-valuenow={endBase + 1}
        sx={{
          position: 'absolute',
          zIndex: 3,
          left: endPos.x + metrics.charWidth - HIT / 2,
          top: endPos.y,
          width: HIT,
          height: hitHeight,
          pointerEvents: 'auto',
          touchAction: 'none',
          cursor: 'ew-resize',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            left: HIT / 2 - 1,
            top: 0,
            width: 2,
            height,
            bgcolor: handleColor,
            borderRadius: 1,
          }}
        />
      </Box>
    </Box>
  );
}

export default SelectionOverlay;

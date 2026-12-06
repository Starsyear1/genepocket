/**
 * 特征条轨道（ARCHITECTURE §6.5 / 视觉修正版）。
 *
 * 坐标口径（P0 修正）：轨道是「当前可见窗口的概览条」，用线性映射
 *   xOf(base) = PAD + ((base - windowStart) / windowBases) * width
 * 而不是「行内列号」映射 —— 后者只按一行 30 bp 折算，任何长于一行的特征都会被推到画布外
 * 再被 overflow 裁成满宽（表现为「紫条横跨整屏」）。
 *
 * 只要特征与窗口有交集就画（左右可截断），布局交给 `core/geometry.layoutLinearFeatures`。
 */
import Box from '@mui/material/Box';
import { useMemo } from 'react';

import {
  layoutLinearFeatures,
  truncateToWidth,
  windowXOf,
} from '../../core/geometry';
import type { Feature } from '../../types';

const LANES = 3;
const LANE_HEIGHT = 14;
const BAR_HEIGHT = 12;
/** 与 `windowXOf` 默认一致 */
const PAD = 16;

export interface FeatureTrackProps {
  features: readonly Feature[];
  /** 可见窗口首个碱基（0-based） */
  windowStart: number;
  /** 可见窗口覆盖碱基数 */
  windowBases: number;
  /** 轨道可用宽度（px，不含内边距） */
  width: number;
  selectedId: string | null;
  mutedColor: string;
  arrowColor: string;
  onSelect: (feature: Feature) => void;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string): number {
  if (typeof document === 'undefined') {
    return text.length * 5.6;
  }
  if (measureCtx === null) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  if (measureCtx === null) {
    return text.length * 5.6;
  }
  measureCtx.font = '9px system-ui, -apple-system, sans-serif';
  return measureCtx.measureText(text).width;
}

/** 特征条轨道（整块可点） */
export function FeatureTrack(props: FeatureTrackProps): JSX.Element {
  const { windowStart, windowBases, width, features } = props;

  const xOf = useMemo(
    () => windowXOf({ windowStart, windowBases, width, padding: PAD }),
    [windowStart, windowBases, width],
  );

  const layout = useMemo(
    () =>
      layoutLinearFeatures(
        features
          .filter((feature) => feature.end > windowStart && feature.start < windowStart + windowBases)
          .map((feature) => ({
            id: feature.id,
            start: feature.start,
            end: feature.end,
            feature,
          })),
        {
          xOf,
          width,
          padding: 0,
          maxLanes: LANES,
          gap: 3,
          minWidth: 4,
        },
      ),
    [features, windowStart, windowBases, width, xOf],
  );

  return (
    <Box
      sx={{
        position: 'relative',
        height: LANES * LANE_HEIGHT,
        flex: '0 0 auto',
        overflow: 'hidden',
      }}
    >
      {layout.bars.map((bar) => {
        const feature = bar.item.feature;
        const barWidth = Math.max(3, bar.x2 - bar.x1);
        const active = feature.id === props.selectedId;
        const label = truncateToWidth(feature.name, barWidth - 8, measureText);
        const showArrow = barWidth > 44 && feature.strand !== 0;
        return (
          <Box
            key={feature.id}
            role="button"
            tabIndex={0}
            onClick={() => props.onSelect(feature)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                props.onSelect(feature);
              }
            }}
            title={feature.name}
            sx={{
              position: 'absolute',
              left: bar.x1,
              top: bar.lane * LANE_HEIGHT + 1,
              width: barWidth,
              height: BAR_HEIGHT,
              bgcolor: feature.color,
              opacity: props.selectedId !== null && !active ? 0.55 : 0.95,
              borderRadius: '3px',
              display: 'flex',
              alignItems: 'center',
              px: '2px',
              cursor: 'pointer',
              boxShadow: active ? `0 0 0 2px ${feature.color}66` : 'none',
              overflow: 'hidden',
            }}
          >
            <Box
              component="span"
              sx={{
                fontSize: 9,
                lineHeight: '10px',
                color: '#FFFFFF',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                flex: '1 1 auto',
              }}
            >
              {barWidth >= 20 ? label.text : ''}
            </Box>
            {showArrow && (
              <Box component="span" sx={{ fontSize: 8, color: props.arrowColor, flex: '0 0 auto' }}>
                {feature.strand === 1 ? '▶' : '◀'}
              </Box>
            )}
          </Box>
        );
      })}

      {layout.dropped > 0 && (
        <Box
          sx={{
            position: 'absolute',
            right: 2,
            bottom: 0,
            fontSize: 8,
            color: props.mutedColor,
            opacity: 0.8,
          }}
        >
          {`+${layout.dropped}`}
        </Box>
      )}
    </Box>
  );
}

export default FeatureTrack;

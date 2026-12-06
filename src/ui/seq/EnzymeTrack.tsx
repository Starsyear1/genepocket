/**
 * 酶切位点轨道（ARCHITECTURE §6.5 / 视觉修正版）。
 *
 * 坐标口径与 `FeatureTrack` 完全一致（同一个 `windowXOf`），因此同一碱基在两条轨道上的
 * x 必然相同，绝不会「轨道各画各的」。
 *
 * 文字规则（由纯函数 `groupEnzymeMarkers` 保证，有单测）：
 * 1. 像素距离 < 10px 的位点合并为一个标记，显示 `▾N`（N = 该位置酶数），点击列出酶名
 * 2. 相邻文字标签起点必须相距 ≥ 56px；放不下的位点只画 `▼`（点击同样可列出酶名）
 */
import Box from '@mui/material/Box';
import { useMemo } from 'react';

import { windowXOf } from '../../core/geometry';
import { groupEnzymeMarkers } from './enzymeMarkers';

export interface EnzymeTrackSite {
  name: string;
  /** 识别序列起点（0-based） */
  base: number;
}

export interface EnzymeTrackProps {
  sites: readonly EnzymeTrackSite[];
  /** 可见窗口首个碱基（0-based） */
  windowStart: number;
  /** 可见窗口覆盖碱基数 */
  windowBases: number;
  /** 轨道可用宽度（px，不含内边距） */
  width: number;
  color: string;
  /** 点击某个位点（可能是聚合位点）→ 打开酶名列表 */
  onSelect: (base: number, names: string[]) => void;
}

/** 与 `windowXOf` 默认一致 */
const PAD = 16;

/** 酶切位点轨道（高度 24dp） */
export function EnzymeTrack(props: EnzymeTrackProps): JSX.Element {
  const { windowStart, windowBases, width, sites } = props;

  const markers = useMemo(() => {
    const xOf = windowXOf({ windowStart, windowBases, width, padding: PAD });
    const inView = sites.filter(
      (site) => site.base >= windowStart && site.base < windowStart + windowBases,
    );
    return groupEnzymeMarkers(inView, { xOf, mergePx: 10, minLabelGapPx: 56 });
  }, [sites, windowStart, windowBases, width]);

  return (
    <Box
      sx={{
        position: 'relative',
        height: 24,
        flex: '0 0 auto',
        overflow: 'hidden',
        borderBottom: 'none',
      }}
    >
      {markers.map((marker) => (
        <Box
          key={`${marker.base}-${marker.x}`}
          role="button"
          tabIndex={0}
          title={marker.names.join(' / ')}
          onClick={() => props.onSelect(marker.base, marker.names)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              props.onSelect(marker.base, marker.names);
            }
          }}
          sx={{
            position: 'absolute',
            left: marker.x - 2,
            top: 0,
            minWidth: 12,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            cursor: 'pointer',
          }}
        >
          <Box sx={{ width: 1, height: 6, bgcolor: props.color }} />
          <Box component="span" sx={{ fontSize: 7, lineHeight: '7px', color: props.color }}>
            ▼
          </Box>
          {marker.showLabel && (
            <Box
              component="span"
              sx={{
                fontSize: 9,
                lineHeight: '10px',
                color: props.color,
                whiteSpace: 'nowrap',
                fontFamily: 'var(--gp-font-ui)',
              }}
            >
              {marker.label}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}

export default EnzymeTrack;

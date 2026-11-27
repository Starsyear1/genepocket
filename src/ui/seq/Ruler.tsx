/**
 * 轨道刻度尺（ARCHITECTURE §6.5 / 与两条轨道同一坐标口径）。
 *
 * 用与 `FeatureTrack` / `EnzymeTrack` 相同的 `windowXOf` 映射，
 * 因此「同一碱基在三处的 x 完全一致」，刻度不会和特征/酶切位点错位。
 */
import Box from '@mui/material/Box';
import { useMemo } from 'react';

import { groupThousands } from '../../core/format';
import { windowXOf } from '../../core/geometry';

/** 候选步长（bp） */
const CANDIDATE_STEPS: readonly number[] = Object.freeze([
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000,
]);

/** 主刻度最小像素间距 */
const MIN_TICK_PX = 48;
const PAD = 16;

export interface RulerProps {
  windowStart: number;
  windowBases: number;
  seqLength: number;
  width: number;
  color: string;
  borderColor: string;
}

/** 刻度尺（高度 20dp） */
export function Ruler(props: RulerProps): JSX.Element {
  const { windowStart, windowBases, seqLength, width, color } = props;

  const ticks = useMemo(() => {
    const xOf = windowXOf({ windowStart, windowBases, width, padding: PAD });
    const pxPerBase = width / Math.max(1, windowBases);
    const step = CANDIDATE_STEPS.find((candidate) => candidate * pxPerBase >= MIN_TICK_PX) ?? 100_000;
    const windowEnd = Math.min(seqLength, windowStart + windowBases);

    const out: Array<{ base: number; x: number; label: string }> = [];
    const first = Math.ceil(windowStart / step) * step;
    for (let base = first; base < windowEnd; base += step) {
      out.push({ base, x: xOf(base), label: groupThousands(base + 1) });
    }
    return out;
  }, [windowStart, windowBases, seqLength, width]);

  return (
    <Box
      sx={{
        position: 'relative',
        height: 20,
        flex: '0 0 auto',
        borderBottom: `1px solid ${props.borderColor}`,
        overflow: 'hidden',
      }}
    >
      {ticks.map((tick) => (
        <Box
          key={tick.base}
          sx={{
            position: 'absolute',
            left: tick.x,
            top: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
          }}
        >
          <Box sx={{ width: 1, height: 5, bgcolor: color, opacity: 0.6 }} />
          <Box
            component="span"
            sx={{
              fontSize: 10,
              lineHeight: '13px',
              color,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
              transform: 'translateX(-1px)',
            }}
          >
            {tick.label}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default Ruler;

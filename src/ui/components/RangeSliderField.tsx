/**
 * 区间参数控件（引物设计页专用，紧凑版）。
 *
 * 两行布局，单参数总高 ≈ 64px：
 *   行 1：label + 下限输入 + `–` + 上限输入 + 单位（+ 右侧提示）
 *   行 2：双滑块（MUI Slider 原生 range 模式）
 *
 * 数字通道用普通 UI 字体 + `tabular-nums`，避免看起来像代码。
 */
import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface RangeSliderFieldProps {
  label: string;
  value: [number, number];
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (value: [number, number]) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 区间滑块 + 双数字输入 */
export function RangeSliderField(props: RangeSliderFieldProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [low, setLow] = useState(String(props.value[0]));
  const [high, setHigh] = useState(String(props.value[1]));

  useEffect(() => {
    setLow(String(props.value[0]));
    setHigh(String(props.value[1]));
  }, [props.value]);

  const commit = (nextLow: string, nextHigh: string): void => {
    const parsedLow = Number.parseFloat(nextLow.replace(/[^0-9.]/g, ''));
    const parsedHigh = Number.parseFloat(nextHigh.replace(/[^0-9.]/g, ''));
    const safeLow = Number.isFinite(parsedLow) ? clamp(parsedLow, props.min, props.max) : props.value[0];
    const safeHigh = Number.isFinite(parsedHigh) ? clamp(parsedHigh, props.min, props.max) : props.value[1];
    const ordered: [number, number] = safeLow <= safeHigh ? [safeLow, safeHigh] : [safeHigh, safeLow];
    props.onChange(ordered);
    setLow(String(ordered[0]));
    setHigh(String(ordered[1]));
  };

  const inputSx = {
    width: 56,
    '& .MuiInputBase-input': {
      py: 0.5,
      px: 0.5,
      fontSize: 13,
      textAlign: 'center',
      fontVariantNumeric: 'tabular-nums',
    },
    '& .MuiOutlinedInput-root': { borderRadius: 1.5 },
  } as const;

  return (
    <Box sx={{ mb: 0.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 32 }}>
        <Typography
          component="span"
          sx={{ flex: '0 0 48px', fontSize: 13, color: tokens.text.secondary }}
        >
          {props.label}
        </Typography>

        <TextField
          size="small"
          value={low}
          onChange={(event) => setLow(event.target.value)}
          onBlur={() => commit(low, high)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit(low, high);
            }
          }}
          inputProps={{ inputMode: 'decimal', 'aria-label': `${props.label} min` }}
          sx={inputSx}
        />
        <Typography component="span" sx={{ fontSize: 12, color: tokens.text.secondary }}>
          –
        </Typography>
        <TextField
          size="small"
          value={high}
          onChange={(event) => setHigh(event.target.value)}
          onBlur={() => commit(low, high)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              commit(low, high);
            }
          }}
          inputProps={{ inputMode: 'decimal', 'aria-label': `${props.label} max` }}
          sx={inputSx}
        />
        {props.unit !== undefined && (
          <Typography component="span" sx={{ fontSize: 12, color: tokens.text.secondary }}>
            {props.unit}
          </Typography>
        )}
        {props.hint !== undefined && (
          <Typography
            component="span"
            sx={{
              ml: 'auto',
              fontSize: 11,
              color: tokens.text.secondary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {props.hint}
          </Typography>
        )}
      </Box>

      <Slider
        size="small"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={[clamp(props.value[0], props.min, props.max), clamp(props.value[1], props.min, props.max)]}
        onChange={(_event, next) => {
          if (Array.isArray(next) && next.length === 2) {
            props.onChange([next[0], next[1]]);
          }
        }}
        sx={{ py: 0.5, mt: -0.25 }}
      />
    </Box>
  );
}

export default RangeSliderField;

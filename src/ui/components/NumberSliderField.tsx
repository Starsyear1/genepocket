/**
 * 滑块 + 可点数字（双通道参数输入，PRD §5.4 / T15）。
 *
 * 滑块适合单手粗调；点数字弹出数字键盘精确输入（`inputMode="decimal"`）。
 * 触控目标：数字按钮 44dp，滑块 32dp 轨道 + 44dp 有效区。
 */
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface NumberSliderFieldProps {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** 显示格式化（默认整数或 1 位小数） */
  format?: (value: number) => string;
  /** 右侧提示（例如 “18–25 bp”） */
  hint?: string;
  onChange: (value: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 参数行 */
export function NumberSliderField(props: NumberSliderFieldProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(props.value));

  useEffect(() => {
    if (!editing) {
      setDraft(String(props.value));
    }
  }, [editing, props.value]);

  const display =
    props.format !== undefined ? props.format(props.value) : String(Math.round(props.value * 10) / 10);

  const commit = (): void => {
    const parsed = Number.parseFloat(draft.replace(/[^0-9.\-]/g, ''));
    if (Number.isFinite(parsed)) {
      props.onChange(clamp(parsed, props.min, props.max));
    }
    setEditing(false);
  };

  return (
    <Box sx={{ mb: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 44 }}>
        <Typography
          component="span"
          sx={{ flex: '0 0 64px', fontSize: 13, color: tokens.text.secondary }}
        >
          {props.label ?? ''}
        </Typography>

        {editing ? (
          <TextField
            autoFocus
            size="small"
            value={draft}
            inputProps={{ inputMode: 'decimal', 'aria-label': props.label ?? '' }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commit();
              }
              if (event.key === 'Escape') {
                setEditing(false);
              }
            }}
            sx={{ flex: '1 1 auto', '& input': { py: 0.75, fontSize: 14 } }}
          />
        ) : (
          <ButtonBase
            onClick={() => setEditing(true)}
            sx={{
              flex: '1 1 auto',
              justifyContent: 'flex-start',
              minHeight: 44,
              px: 1,
              borderRadius: 1.5,
              bgcolor: tokens.bg.surfaceAlt,
              border: `1px solid ${tokens.border}`,
            }}
          >
            <Typography
              component="span"
              sx={{ fontSize: 15, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
            >
              {display}
            </Typography>
            {props.unit !== undefined && (
              <Typography component="span" sx={{ fontSize: 12, color: tokens.text.secondary, ml: 0.5 }}>
                {props.unit}
              </Typography>
            )}
          </ButtonBase>
        )}
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Slider
          size="small"
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          value={clamp(props.value, props.min, props.max)}
          onChange={(_event, next) => props.onChange(Array.isArray(next) ? next[0] : next)}
          sx={{ flex: '1 1 auto', py: 0.5 }}
        />
        {props.hint !== undefined && (
          <Typography
            component="span"
            sx={{ flex: '0 0 auto', fontSize: 11, color: tokens.text.secondary, minWidth: 78, textAlign: 'right' }}
          >
            {props.hint}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

export default NumberSliderField;

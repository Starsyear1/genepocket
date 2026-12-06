/**
 * 分段控件（单酶/双酶、环/线、多行/单行、单/双酶切）。
 * 自绘而非 ToggleButtonGroup：44dp 触控 + 主题色完全可控。
 */
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';

import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  /** 紧凑模式用于顶栏（高度 32） */
  compact?: boolean;
  ariaLabel?: string;
}

/** 分段控件 */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const height = props.compact === true ? 32 : 40;

  return (
    <Box
      role="radiogroup"
      aria-label={props.ariaLabel}
      sx={{
        display: 'inline-flex',
        p: '2px',
        borderRadius: 999,
        bgcolor: tokens.bg.surfaceAlt,
        border: `1px solid ${tokens.border}`,
      }}
    >
      {props.options.map((option) => {
        const active = option.value === props.value;
        return (
          <ButtonBase
            key={option.value}
            role="radio"
            aria-checked={active}
            onClick={() => props.onChange(option.value)}
            sx={{
              minHeight: height - 6,
              px: 1.5,
              borderRadius: 999,
              fontSize: props.compact === true ? 13 : 12,
              fontWeight: active ? 600 : 400,
              whiteSpace: 'nowrap',
              color: active ? '#FFFFFF' : tokens.text.secondary,
              bgcolor: active ? tokens.primary : 'transparent',
            }}
          >
            {option.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

export default SegmentedControl;

/**
 * MUI 主题：与 theme/tokens.ts 一一对齐，避免「MUI 蓝」和「品牌蓝」并存。
 */
import { createTheme, type Theme } from '@mui/material/styles';

import { FONT_FAMILY_MONO, FONT_FAMILY_UI, SPACE, TOUCH, tokensFor } from './tokens';

/** 建立指定模式的主题 */
export function buildTheme(mode: 'light' | 'dark'): Theme {
  const tokens = tokensFor(mode);
  return createTheme({
    palette: {
      mode,
      background: {
        default: tokens.bg.canvas,
        paper: tokens.bg.surface,
      },
      primary: { main: tokens.primary, contrastText: mode === 'dark' ? '#0B1020' : '#FFFFFF' },
      secondary: { main: tokens.enzymeMark },
      error: { main: tokens.warning },
      text: {
        primary: tokens.text.primary,
        secondary: tokens.text.secondary,
      },
      divider: tokens.border,
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: FONT_FAMILY_UI,
      fontSize: 14,
      h1: { fontSize: 22, fontWeight: 700 },
      h2: { fontSize: 20, fontWeight: 700 },
      h3: { fontSize: 18, fontWeight: 600 },
      h4: { fontSize: 18, fontWeight: 600 },
      body1: { fontSize: 14, lineHeight: 1.5 },
      body2: { fontSize: 13, lineHeight: 1.45 },
      caption: { fontSize: 12 },
      button: { textTransform: 'none', fontWeight: 600 },
    },
    spacing: SPACE.sm,
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          code: { fontFamily: FONT_FAMILY_MONO },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            minHeight: TOUCH.min,
            borderRadius: 10,
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            // 触控最小 44dp（PRD 6.2）
            minWidth: TOUCH.min,
            minHeight: TOUCH.min,
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: { minHeight: TOUCH.primary },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paper: {
            backgroundImage: 'none',
          },
        },
      },
      MuiDialog: {
        defaultProps: {
          // 移动端 Dialog 不使用全屏，但内容超高时内部滚动
          scroll: 'paper',
        },
      },
      MuiSnackbar: {
        defaultProps: {
          anchorOrigin: { vertical: 'bottom', horizontal: 'center' },
        },
      },
      MuiTooltip: {
        defaultProps: {
          enterTouchDelay: 400,
          leaveTouchDelay: 2000,
        },
      },
    },
  });
}

export const lightTheme = buildTheme('light');
export const darkTheme = buildTheme('dark');

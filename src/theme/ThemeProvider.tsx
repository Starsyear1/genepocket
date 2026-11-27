/**
 * 主题提供者：跟随系统（matchMedia）+ CssBaseline + CSS 变量下发。
 *
 * 批次 1 的 `mode` 走组件内部状态（占位）；批次 2 由 `uiStore` 注入受控值，
 * 因此这里同时支持 controlled / uncontrolled 两种用法。
 */
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider as MuiThemeProvider } from '@mui/material/styles';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { ThemeMode } from '../types';
import { buildTheme } from './muiTheme';
import { tokensFor } from './tokens';

interface ThemeContextValue {
  /** 用户选择（可能是 system） */
  themeMode: ThemeMode;
  /** 实际生效（system 已解析） */
  resolvedMode: 'light' | 'dark';
  setThemeMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeMode: 'system',
  resolvedMode: 'light',
  setThemeMode: () => undefined,
});

/** 取系统偏好（SSR/测试环境没有 matchMedia 时回落 light） */
function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export interface ThemeProviderProps {
  children: ReactNode;
  /** 受控值（批次 2 由 uiStore 传入） */
  mode?: ThemeMode;
  onModeChange?: (mode: ThemeMode) => void;
}

export function ThemeProvider({ children, mode, onModeChange }: ThemeProviderProps): JSX.Element {
  const [innerMode, setInnerMode] = useState<ThemeMode>(mode ?? 'system');
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

  const themeMode: ThemeMode = mode ?? innerMode;

  const setThemeMode = useCallback(
    (next: ThemeMode) => {
      if (mode === undefined) {
        setInnerMode(next);
      }
      onModeChange?.(next);
    },
    [mode, onModeChange],
  );

  // 跟随系统：system 模式下监听 prefers-color-scheme
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (ev: MediaQueryListEvent): void => {
      setSystemDark(ev.matches);
    };
    setSystemDark(mql.matches);
    mql.addEventListener('change', handler);
    return () => {
      mql.removeEventListener('change', handler);
    };
  }, []);

  const resolvedMode: 'light' | 'dark' =
    themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;

  const theme = useMemo(() => buildTheme(resolvedMode), [resolvedMode]);

  // 把颜色令牌下发成 CSS 变量，供 Tailwind 原子类与非 MUI 的 SVG 使用
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const tokens = tokensFor(resolvedMode);
    const root = document.documentElement;
    root.dataset.theme = resolvedMode;
    root.style.setProperty('--gp-bg-canvas', tokens.bg.canvas);
    root.style.setProperty('--gp-bg-surface', tokens.bg.surface);
    root.style.setProperty('--gp-bg-surface-alt', tokens.bg.surfaceAlt);
    root.style.setProperty('--gp-text-primary', tokens.text.primary);
    root.style.setProperty('--gp-text-secondary', tokens.text.secondary);
    root.style.setProperty('--gp-border', tokens.border);
    root.style.setProperty('--gp-primary', tokens.primary);
  }, [resolvedMode]);

  const value = useMemo<ThemeContextValue>(
    () => ({ themeMode, resolvedMode, setThemeMode }),
    [themeMode, resolvedMode, setThemeMode],
  );

  return (
    <ThemeContext.Provider value={value}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeContext.Provider>
  );
}

/** 读取当前主题状态（组件内使用） */
export function useThemeMode(): ThemeContextValue {
  return useContext(ThemeContext);
}

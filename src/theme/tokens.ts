/**
 * 设计令牌（ARCHITECTURE §12.2）。浅/深两套，颜色唯一来源。
 * 组件禁止硬编码颜色，一律用 `tokensFor(mode)` 或 CSS 变量。
 */

export const FONT_FAMILY_MONO =
  "ui-monospace, 'SF Mono', Menlo, Consolas, 'Roboto Mono', monospace";
export const FONT_FAMILY_UI = "system-ui, -apple-system, 'Roboto', sans-serif";

/** 间距（px） */
export const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

/** 触控尺寸（dp） */
export const TOUCH = {
  min: 44,
  primary: 48,
  gap: 8,
} as const;

/** 字号（px） */
export const FONT_SIZE = {
  seqBase: 14,
  seqMin: 8,
  seqMax: 32,
  uiBody: 14,
  uiTitle: 18,
  uiCaption: 12,
} as const;

/** 序列内容区底部额外留白（PRD 6.2 硬性） */
export const SAFE_BOTTOM_EXTRA = 32;

export type BaseKey = 'A' | 'T' | 'G' | 'C' | 'N';

export interface ThemeTokens {
  bg: { canvas: string; surface: string; surfaceAlt: string };
  text: { primary: string; secondary: string };
  border: string;
  primary: string;
  selection: { fill: string; handle: string };
  enzymeMark: string;
  /** 图谱最外圈酶切刻度的中性色（不抢特征颜色的视觉优先级） */
  enzymeTick: string;
  primerMark: string;
  diff: { mismatch: string; insertion: string; deletion: string };
  warning: string;
  overlayScrim: string;
  /** 碱基色（D11：同色相不同明度；浅色下 G 不用纯黄） */
  bases: Record<BaseKey, string>;
}

export const LIGHT_TOKENS: ThemeTokens = {
  bg: { canvas: '#F6F7F9', surface: '#FFFFFF', surfaceAlt: '#EEF0F4' },
  text: { primary: '#101828', secondary: '#5A6066' },
  border: 'rgba(16,24,40,0.10)',
  primary: '#1D6FE0',
  selection: { fill: 'rgba(29,111,224,0.18)', handle: '#1D6FE0' },
  enzymeMark: '#7A3FA8',
  enzymeTick: '#94A3B8',
  primerMark: '#B25E00',
  diff: { mismatch: '#B3261E', insertion: '#0F766E', deletion: '#7C3AED' },
  warning: '#B3261E',
  overlayScrim: 'rgba(0,0,0,0.40)',
  bases: {
    A: '#16A34A',
    T: '#DC2626',
    G: '#D97706',
    C: '#2563EB',
    N: '#64748B',
  },
};

export const DARK_TOKENS: ThemeTokens = {
  bg: { canvas: '#0B1220', surface: '#151C2C', surfaceAlt: '#1D2637' },
  text: { primary: '#E6E8EA', secondary: '#A8B0B6' },
  border: 'rgba(255,255,255,0.10)',
  primary: '#7FB3FF',
  selection: { fill: 'rgba(127,179,255,0.24)', handle: '#7FB3FF' },
  enzymeMark: '#C9A6F0',
  enzymeTick: '#64748B',
  primerMark: '#FFB870',
  diff: { mismatch: '#FF8A80', insertion: '#57D6C9', deletion: '#BFA3FF' },
  warning: '#FF8A80',
  overlayScrim: 'rgba(0,0,0,0.64)',
  // 深色下每个碱基色提亮一档，对比度 > 7:1（PRD 6.3）
  bases: {
    A: '#4ADE80',
    T: '#F87171',
    G: '#FBBF24',
    C: '#60A5FA',
    N: '#94A3B8',
  },
};

/** 按模式取整套令牌 */
export function tokensFor(mode: 'light' | 'dark'): ThemeTokens {
  return mode === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
}

/** 碱基颜色（非 ACGT 一律走 N 色） */
export function baseColor(base: string, mode: 'light' | 'dark' = 'light'): string {
  const tokens = tokensFor(mode);
  const key = base.toUpperCase() as BaseKey;
  return tokens.bases[key] ?? tokens.bases.N;
}

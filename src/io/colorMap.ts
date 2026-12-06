/**
 * 特征颜色：类型默认色（浅/深两套）+ 颜色串归一化（ARCHITECTURE §12.2）。
 * 颜色优先级：文件自带 → 类型默认 → 用户改。
 */
import type { FeatureType } from '../types';

export interface FeatureColorPair {
  light: string;
  dark: string;
}

/** 12 类特征默认色（深色模式提高明度以保证对比度） */
export const FEATURE_COLORS: Readonly<Record<FeatureType, FeatureColorPair>> = {
  ori: { light: '#4B5563', dark: '#9CA3AF' },
  promoter: { light: '#7C3AED', dark: '#BFA3FF' },
  cds: { light: '#0E7C86', dark: '#5ED3DE' },
  terminator: { light: '#B45309', dark: '#FFB870' },
  resistance: { light: '#B91C1C', dark: '#FF9A90' },
  tag: { light: '#1D4ED8', dark: '#93B4FF' },
  primer_bind: { light: '#C2410C', dark: '#FFA06B' },
  rbs: { light: '#047857', dark: '#5FE0A8' },
  polyA: { light: '#7E22CE', dark: '#C9A6F0' },
  ltr: { light: '#0F766E', dark: '#57D6C9' },
  misc: { light: '#6B7280', dark: '#B7BDC6' },
  other: { light: '#52525B', dark: '#A1A1AA' },
};

/** 允许的 FeatureType，反序列化时用于校验 */
export const FEATURE_TYPES: readonly FeatureType[] = Object.freeze([
  'promoter',
  'cds',
  'terminator',
  'ori',
  'resistance',
  'tag',
  'primer_bind',
  'rbs',
  'polyA',
  'ltr',
  'misc',
  'other',
]);

/** 类型默认色（mode 只影响明度） */
export function featureColorFor(type: FeatureType, mode: 'light' | 'dark' = 'light'): string {
  return FEATURE_COLORS[type][mode];
}

/** 通用取色板 15 色（标注 / 引物共用，两行 8+7） */
export const PALETTE_COLORS: readonly string[] = [
  '#4CAF50', '#2E7D32', '#F57C00', '#D32F2F', '#1976D2', '#FBC02D', '#808080', '#4FC3F7',
  '#90CAF9', '#F48FB1', '#7B1FA2', '#B39DDB', '#F8BBD0', '#26C6DA', '#F5E6C8',
];

/** 新建标注 / 引物时随机分配一个取色板颜色 */
export function randomPaletteColor(): string {
  return PALETTE_COLORS[Math.floor(Math.random() * PALETTE_COLORS.length)];
}

/**
 * 颜色串归一化为 '#RRGGBB'（大写）。
 * 接受 `#abc` / `abc` / `#AABBCC` / `AABBCC`；非法值返回 null（调用方回退默认色）。
 */
export function normalizeColor(input: string | null | undefined): string | null {
  if (input === null || input === undefined) {
    return null;
  }
  let text = input.trim();
  if (text.startsWith('#')) {
    text = text.slice(1);
  }
  if (/^[0-9a-fA-F]{3}$/.test(text)) {
    const r = text[0];
    const g = text[1];
    const b = text[2];
    return `#${r}${g}${b}${r}${g}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(text)) {
    return `#${text}`.toUpperCase();
  }
  return null;
}

/** 从 qualifiers 里挑颜色（SnapGene/Benchling/GenBank 三种写法） */
export function colorFromQualifiers(
  qualifiers: Record<string, string | string[]>,
): string | null {
  const keys = ['ApEinfo_fwdcolor', 'ApEinfo_revcolor', 'color', 'Color'];
  for (const key of keys) {
    const raw = qualifiers[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const normalized = normalizeColor(value);
    if (normalized !== null) {
      return normalized;
    }
  }
  return null;
}

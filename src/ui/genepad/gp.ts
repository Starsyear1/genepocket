/**
 * GenePad 1:1 视觉契约（由 team lead 维护，其他模块只读取、不要修改本文件）。
 *
 * 取色来源：用户提供的 GenePad 安卓截图 + GenePad 官方 docs/shots/*.webp。
 * 所有新 UI 一律从这里取色，禁止在组件里散落硬编码色值。
 */
import type { FeatureType } from '../../types';
import {
  AA_CATEGORY_BG,
  type AminoAcidCategory,
} from '../../data/aminoAcids';

export type GpMode = 'light' | 'dark';

export interface GpPalette {
  /** 页面底板 */
  canvas: string;
  /** 卡片 / 弹层 / 工具栏底色 */
  surface: string;
  /** 序列区底色 */
  seqBg: string;
  /** 主文字（碱基、标题） */
  text: string;
  /** 次级文字（行号、刻度数字、说明） */
  sub: string;
  /** 更弱的文字（禁用态） */
  faint: string;
  /** 分隔线 / 描边 */
  border: string;
  /** 品牌蓝：选中态、主按钮、光标、链接 */
  blue: string;
  /** 品牌蓝浅底 */
  blueSoft: string;
  /** 品牌蓝更浅（蓝色特征条） */
  blueBar: string;
  /** 选区高亮（GenePad 桌面版为蓝色，安卓版为橙黄） */
  selection: string;
  /** 选区文字 */
  selectionText: string;
  /** 橙色特征条（启动子 / 增强子） */
  orangeBar: string;
  /** 绿色特征条（CDS / 表达蛋白） */
  greenBar: string;
  /** 绿色浅（引物框描边 / ori） */
  greenSoft: string;
  /** 灰色特征条 */
  greyBar: string;
  /** 粉色特征条（RBS） */
  pinkBar: string;
  /** 黄色特征条 / 识别序列方块 */
  yellowBar: string;
  /** 酶名 / 酶三角标 */
  red: string;
  /** 危险操作文字 */
  danger: string;
  /** 刻度线 */
  tick: string;
  /** 遮罩 */
  scrim: string;
}

const LIGHT: GpPalette = {
  canvas: '#F5F6F8',
  surface: '#FFFFFF',
  seqBg: '#FFFFFF',
  text: '#1B1B1B',
  sub: '#8A8F98',
  faint: '#B9BEC6',
  border: '#E4E7EC',
  blue: '#2F6FED',
  blueSoft: '#E8F0FE',
  blueBar: '#8EB6F5',
  selection: '#F6C98A',
  selectionText: '#1B1B1B',
  orangeBar: '#F4B472',
  greenBar: '#39B54A',
  greenSoft: '#8ED7A0',
  greyBar: '#9A9A9A',
  pinkBar: '#F2A0BC',
  yellowBar: '#F7D154',
  red: '#D0342C',
  danger: '#DC2626',
  tick: '#9AA0A8',
  scrim: 'rgba(20, 24, 32, 0.42)',
};

const DARK: GpPalette = {
  canvas: '#15181D',
  surface: '#1E2229',
  seqBg: '#1A1E24',
  text: '#ECEFF4',
  sub: '#939AA6',
  faint: '#646C78',
  border: '#333A44',
  blue: '#5B90F5',
  blueSoft: '#24354F',
  blueBar: '#4A78C8',
  selection: '#8A6428',
  selectionText: '#F5F5F5',
  orangeBar: '#B8793C',
  greenBar: '#2E8B45',
  greenSoft: '#3E7A55',
  greyBar: '#6C737D',
  pinkBar: '#B4658A',
  yellowBar: '#B69A32',
  red: '#F0756C',
  danger: '#F87171',
  tick: '#6C737D',
  scrim: 'rgba(0, 0, 0, 0.6)',
};

export function gpPalette(mode: GpMode): GpPalette {
  return mode === 'dark' ? DARK : LIGHT;
}

/** 浅色常量（不随主题切换的场合使用，例如导出图片） */
export const GP = LIGHT;

/**
 * GenePad 的注释类型 → 颜色。
 * 官方截图对应关系：
 *   CDS / Express protein / superfold GFP → 绿
 *   promoter / enhancer / SV40 promoter / CMV enhancer → 橙
 *   MCS / protein_bind → 蓝
 *   ori / rep_origin → 黄
 *   RBS → 粉
 *   terminator / misc_feature / Kozak / Tol2 end → 灰
 */
export function gpFeatureColor(type: FeatureType, strand = 1): string {
  switch (type) {
    case 'cds':
    case 'tag':
      return LIGHT.greenBar;
    case 'promoter':
    case 'rbs':
      return type === 'rbs' ? LIGHT.pinkBar : LIGHT.orangeBar;
    case 'ori':
      return LIGHT.yellowBar;
    case 'resistance':
      return LIGHT.blueBar;
    case 'primer_bind':
      return LIGHT.greenSoft;
    case 'polyA':
    case 'terminator':
    case 'ltr':
    case 'misc':
    case 'other':
    default:
      return strand === -1 ? '#A6A6A6' : LIGHT.greyBar;
  }
}

/** 深色模式下的注释色（按亮度衰减，避免刺眼） */
export function gpFeatureColorDark(type: FeatureType, strand = 1): string {
  const base = gpFeatureColor(type, strand);
  const darkMap: Record<string, string> = {
    [LIGHT.greenBar]: DARK.greenBar,
    [LIGHT.orangeBar]: DARK.orangeBar,
    [LIGHT.pinkBar]: DARK.pinkBar,
    [LIGHT.yellowBar]: DARK.yellowBar,
    [LIGHT.blueBar]: DARK.blueBar,
    [LIGHT.greenSoft]: DARK.greenSoft,
    [LIGHT.greyBar]: DARK.greyBar,
    '#A6A6A6': '#7A818B',
  };
  return darkMap[base] ?? DARK.greyBar;
}

/**
 * 箭头形注释条：正链 = 左端平齐、右端突出三角箭头；负链镜像（左端三角箭头、右端平齐）；
 * strand 0（无方向）= 无箭头纯矩形（clip-path none，flat bar）。
 * 概览轨与序列行内共用，改这里两处自动生效。
 */
export function gpArrowClip(strand: 1 | -1 | 0, headPx = 10): string {
  if (strand === 0) {
    return 'none';
  }
  if (strand === 1) {
    return `polygon(0 0, calc(100% - ${headPx}px) 0, 100% 50%, calc(100% - ${headPx}px) 100%, 0 100%)`;
  }
  return `polygon(${headPx}px 0, 100% 0, 100% 100%, ${headPx}px 100%, 0 50%)`;
}

/**
 * 氨基酸彩色 chip 配色（用户参考图 7 组分类色，全部浅色底）。
 * 分组：脂肪族红 / 芳香族黄绿 / 酸性橙 / 碱性蓝 / 羟基粉 / 含硫琥珀 / 酰胺藏青；
 * 终止与未知统一灰。色值唯一来源是 data/aminoAcids.ts 的 AA_CATEGORY_BG。
 * @param aa 单字母大写氨基酸代号
 */
export function gpAaColor(aa: string): string {
  const category = AA_LETTER_CATEGORY[aa.toUpperCase()];
  return category === undefined ? '#D5D9DF' : AA_CATEGORY_BG[category];
}

/** 单字母 → 类别（与 AMINO_ACIDS 数据保持一致，仅用于取色） */
const AA_LETTER_CATEGORY: Readonly<Record<string, AminoAcidCategory>> = {
  A: 'aliphatic',
  V: 'aliphatic',
  L: 'aliphatic',
  I: 'aliphatic',
  P: 'aliphatic',
  G: 'aliphatic',
  F: 'aromatic',
  W: 'aromatic',
  Y: 'aromatic',
  D: 'acidic',
  E: 'acidic',
  K: 'basic',
  R: 'basic',
  H: 'basic',
  S: 'hydroxylic',
  T: 'hydroxylic',
  C: 'sulfur',
  M: 'sulfur',
  N: 'amide',
  Q: 'amide',
};

/** GenePad 序列块的固定层高（px，逻辑像素） */
export const GP_SEQ = {
  /** 顶部线性概览轨 */
  overviewH: 64,
  /** 正向链 */
  strandH: 22,
  /**
   * 刻度尺（GenePad 式：无独立行号行，每 10bp 的坐标数字直接标在尺线上方；
   * 数字区 0-11，横线 y=20，数字与线间距 9px 不重叠）
   */
  rulerH: 28,
  /** 反向互补链 */
  reverseH: 22,
  /** 酶名标注行（红色三角 + 名称，空层照占位） */
  enzymeH: 18,
  /** 注释箭头条（每泳道） */
  featureH: 16,
  /** 氨基酸翻译行（彩色 chip，空区占位） */
  translationH: 22,
  /**
   * 引物轨道：正/反两条半泳道各 18px
   * （正向引物在正链碱基上方、反向引物在反链碱基下方，均为直角梯形箭头 + 引物名）
   */
  primerH: 36,
  /** 块之间的分隔留白（分隔线 1px 另计） */
  blockGap: 6,
  /** 左侧行号栏宽 */
  gutterW: 46,
  /** 左侧工具栏宽 */
  railW: 52,
  /** 顶部两行工具栏总高 */
  topH: 96,
  /** 底部搜索栏高 */
  bottomH: 56,
} as const;

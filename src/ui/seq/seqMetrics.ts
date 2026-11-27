/**
 * 序列视图像素换算（演示层，不含生物学算法）。
 *
 * 与 ARCHITECTURE §6.1/§6.5 的公式一一对应：
 *   xOf(base) = 原点(= gutterWidth，纯 padding) + (base 所在 10 组起点) * perGroupW + 组内偏移
 * 碱基连排：组间无空隙，perGroupW = groupSize * charWidth。
 */
import { GP_SEQ } from '../genepad/gp';
import type { SeqLayout } from '../../types';
import { PRIMER_SUBLANE_H } from './primerLanes';

export interface SeqMetrics {
  charWidth: number;
  groupSize: number;
  groupGap: number;
  gutterWidth: number;
  /** 一个 10 bp 组（含组间空隙）的宽度 */
  perGroupW: number;
  lineHeight: number;
  /** 每行整块高度（多行模式下含酶切标签/特征条/双链/刻度），yOf/baseAt 用它 */
  rowHeight: number;
  basesPerLine: number;
  /** 容器可用宽度（含行首坐标列） */
  contentWidth: number;
  /** 相对内容左边界（内容已含 16px 左内边距） */
  xOf: (base: number) => number;
  /** 相对内容顶部 */
  yOf: (base: number) => number;
  lineOf: (base: number) => number;
  /** 命中测试：内容坐标 + scrollTop → base（越界返回 null） */
  baseAt: (x: number, y: number, scrollTop: number) => number | null;
  /** 当前可见窗口的首尾碱基 */
  windowRange: (scrollTop: number, viewportHeight: number) => { start: number; end: number };
}

/**
 * 碱基像素原点：gutterWidth 语义 = 内容区左侧纯 padding（GenePad 式，固定 8px），
 * xOf/baseAt 的原点必须是它，否则命中测试会整体偏移。
 */
const ORIGIN_FALLBACK = 8;

/** 由布局算出换算器；`rowHeightPx` 与 `layout.lineHeight` 不同时（显示翻译行）以它为准 */
export function makeSeqMetrics(
  layout: SeqLayout,
  seqLength: number,
  rowHeightPx?: number,
  /** 变高行：每行顶部 y 的前缀和（长度 = totalLines + 1） */
  rowOffsets?: readonly number[],
): SeqMetrics {
  const charWidth = layout.charWidth;
  // 碱基连排：组间空隙恒为 0（组宽 = 组内碱基宽之和）
  const groupGap = 0;
  const groupSize = layout.groupSize > 0 ? layout.groupSize : 10;
  const perGroupW = groupSize * charWidth + groupGap;
  const bpl = Math.max(1, layout.basesPerLine);
  const rowHeight = Math.max(1, rowHeightPx ?? layout.lineHeight);
  const originX = layout.gutterWidth > 0 ? layout.gutterWidth : ORIGIN_FALLBACK;

  const lineOf = (base: number): number => Math.floor(base / bpl);

  const xOf = (base: number): number => {
    const col = base % bpl;
    const group = Math.floor(col / groupSize);
    const inGroup = col % groupSize;
    return originX + group * perGroupW + inGroup * charWidth;
  };

  const rowOfY = (absY: number): number => {
    if (rowOffsets === undefined || rowOffsets.length < 2) {
      return Math.floor(absY / rowHeight);
    }
    const total = rowOffsets.length - 1;
    let lo = 0;
    let hi = total;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (rowOffsets[mid] <= absY) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return Math.min(Math.max(0, lo), total - 1);
  };

  const yOf = (base: number): number => {
    const row = lineOf(base);
    if (rowOffsets === undefined || rowOffsets.length < 2) {
      return row * rowHeight;
    }
    return rowOffsets[Math.min(row, rowOffsets.length - 2)];
  };

  const baseAt = (x: number, y: number, scrollTop: number): number | null => {
    const row = rowOfY(y + scrollTop);
    if (row < 0) {
      return null;
    }
    const rx = x - originX;
    let col = 0;
    if (rx > 0) {
      const group = Math.floor(rx / perGroupW);
      const within = rx - group * perGroupW;
      const inGroup = Math.min(groupSize - 1, Math.max(0, Math.floor(within / charWidth)));
      col = group * groupSize + inGroup;
      if (col >= bpl) {
        col = bpl - 1;
      }
    }
    const base = row * bpl + col;
    if (base < 0 || base >= seqLength) {
      return null;
    }
    return base;
  };

  const windowRange = (scrollTop: number, viewportHeight: number): { start: number; end: number } => {
    const firstRow = Math.max(0, rowOfY(scrollTop));
    let endRow = firstRow;
    if (rowOffsets === undefined || rowOffsets.length < 2) {
      endRow = firstRow + Math.ceil(viewportHeight / rowHeight) + 1;
    } else {
      const endY = scrollTop + Math.max(1, viewportHeight);
      const total = rowOffsets.length - 1;
      while (endRow < total - 1 && rowOffsets[endRow + 1] < endY) {
        endRow += 1;
      }
      endRow += 1;
    }
    const start = Math.min(seqLength, firstRow * bpl);
    const end = Math.min(seqLength, endRow * bpl);
    return { start, end };
  };

  return {
    charWidth,
    groupSize,
    groupGap,
    gutterWidth: layout.gutterWidth,
    perGroupW,
    lineHeight: layout.lineHeight,
    rowHeight,
    basesPerLine: bpl,
    contentWidth: layout.contentWidth,
    xOf,
    yOf,
    lineOf,
    baseAt,
    windowRange,
  };
}

/** 序列缩放 8 档（字号 px）。碱基宽 = fontSize × MONO_RATIO（半像素对齐） */
export const SEQ_FONT_STEPS: readonly number[] = Object.freeze([10, 12, 14, 16, 18, 22, 26, 30]);

/** 当前字号在档位中的下标（不在档位上时取最近） */
export function indexOfFontStep(fontSizePx: number): number {
  let best = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  SEQ_FONT_STEPS.forEach((step, index) => {
    const diff = Math.abs(step - fontSizePx);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = index;
    }
  });
  return best;
}

/** 缩放一档；越界夹取（返回夹取后的字号） */
export function stepFontSize(fontSizePx: number, delta: 1 | -1): number {
  const index = indexOfFontStep(fontSizePx);
  const next = Math.min(SEQ_FONT_STEPS.length - 1, Math.max(0, index + delta));
  return SEQ_FONT_STEPS[next];
}

// ---------------------------------------------------------------------------
// GenePad 8 层序列块高度（rowHeight）
//
// 纪律：rowHeight 是「整块高度」（yOf/baseAt 用它定位行），而 lineHeight 必须
// 保持 layout.lineHeight（字符行高）。历史 bug 曾把 lineHeight 设成块高，导致
// 每个碱基继承 99px 行高。两者绝不能混用。
// ---------------------------------------------------------------------------

/** 注释箭头条固定泳道数（虚拟列表要求每行等高，故取全局固定值） */
export const GP_FEATURE_LANES = 2;

/** 序列块各层实际高度（随字号 / 空轨道动态变化） */
export interface SeqLaneMetrics {
  strandH: number;
  rulerH: number;
  reverseH: number;
  enzymeH: number;
  featureH: number;
  /** ORF 预测轨道（仅开启「在序列模块中显示」时占用；重叠 ORF 分行） */
  orfH: number;
  /** 本行 ORF 泳道数（0 = 无 ORF） */
  orfLanes: number;
  featureLanes: number;
  translationH: number;
  /** 正向引物泳道（正链上方） */
  primerFwdH: number;
  /** 反向引物泳道（反链下方） */
  primerRevH: number;
  /** 本行正向引物子泳道数（重叠引物一层叠一层） */
  primerFwdLanes: number;
  /** 本行反向引物子泳道数 */
  primerRevLanes: number;
  /** 两条引物泳道合计 */
  primerH: number;
  blockGap: number;
  /** 整块高度（虚拟列表 rowHeight） */
  rowHeight: number;
}

export interface SeqLaneFlags {
  showEnzymes: boolean;
  showFeatures: boolean;
  showOrfs?: boolean;
  showTranslation: boolean;
  showPrimers: boolean;
}

/**
 * 按字号与「本行是否有内容」计算层高：
 * - 正向 / 反向链高度随字号放大，避免放大后碱基上下被裁切；
 * - 没有酶切 / 注释 / 翻译 / 引物的轨道直接收成 0，去掉分界线前的整段空白；
 * - 刻度尺保持 28px（数字 9px + 横线位置固定）。
 */
export function gpLaneMetrics(
  fontSizePx: number,
  flags: SeqLaneFlags,
  featureLanes: number = GP_FEATURE_LANES,
  orfLanes: number = 1,
  primerFwdLanes: number = 1,
  primerRevLanes: number = 1,
): SeqLaneMetrics {
  const font = Math.max(8, fontSizePx);
  const strandH = Math.max(GP_SEQ.strandH, Math.ceil(font * 1.45));
  const rulerH = GP_SEQ.rulerH;
  // 酶名与碱基同字号后，轨道需要按字号增高（▲ + 一行酶名）
  const enzymeH = flags.showEnzymes ? Math.max(GP_SEQ.enzymeH, Math.ceil(font * 1.9)) : 0;
  const featureH = flags.showFeatures ? GP_SEQ.featureH : 0;
  const lanes = flags.showOrfs === true ? Math.max(1, orfLanes) : 0;
  const orfH = lanes * 14;
  const translationH = flags.showTranslation ? GP_SEQ.translationH : 0;
  // 引物按重叠情况分层：每条子泳道 18px（名字 10px + 箭头 6px + 余量）
  const fwdLaneCount = flags.showPrimers ? Math.max(1, Math.floor(primerFwdLanes)) : 0;
  const revLaneCount = flags.showPrimers ? Math.max(1, Math.floor(primerRevLanes)) : 0;
  const primerFwdH = fwdLaneCount * PRIMER_SUBLANE_H;
  const primerRevH = revLaneCount * PRIMER_SUBLANE_H;
  const primerH = primerFwdH + primerRevH;
  const hasExtra =
    flags.showEnzymes ||
    flags.showFeatures ||
    flags.showOrfs === true ||
    flags.showTranslation ||
    flags.showPrimers;
  const blockGap = hasExtra ? 4 : 2;
  const rowHeight =
    strandH +
    rulerH +
    strandH +
    enzymeH +
    featureH * featureLanes +
    orfH +
    translationH +
    primerH +
    1 +
    blockGap;
  return {
    strandH,
    rulerH,
    reverseH: strandH,
    enzymeH,
    featureH,
    orfH,
    orfLanes: lanes,
    featureLanes,
    translationH,
    primerFwdH,
    primerRevH,
    primerFwdLanes: fwdLaneCount,
    primerRevLanes: revLaneCount,
    primerH,
    blockGap,
    rowHeight,
  };
}

/**
 * 8 层序列块总高（GenePad 式：无独立行号行，坐标数字并入刻度尺）。
 * 保留给旧调用；新代码请用 gpLaneMetrics（按字号/空轨道动态计算）。
 */
export function gpRowHeight(featureLanes: number = GP_FEATURE_LANES): number {
  return gpLaneMetrics(12, {
    showEnzymes: true,
    showFeatures: true,
    showOrfs: false,
    showTranslation: true,
    showPrimers: true,
  }, featureLanes).rowHeight;
}

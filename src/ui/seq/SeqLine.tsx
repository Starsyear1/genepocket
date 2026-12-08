/**
 * 序列块：从上到下严格 8 层。
 *
 *   1 正向链   22px  小写黑色碱基，等宽连排（组间无空隙）
 *   2 刻度尺   28px  细横线 + 每 10bp 长竖刻 / 每 5bp 短竖刻；
 *                    长刻上方标坐标数字（1-based，无独立行号行）
 *   3 反向链   22px  逐列互补（小写黑色），与正向链逐列对齐
 *   4 酶切标注 18px  红色 ▲ + 红色小字酶名（同列多酶分行堆叠）；双击 open('enzyme')，单击 onEnzymeQuick
 *   5 注释条   16px/泳道  gpFeatureColor 取色 + gpArrowClip 箭头形 + 居中深色特征名
 *   6 翻译行   22px  只翻译 CDS 注释覆盖区域：每密码子一个彩色 chip（gpAaColor 浅色系），
 *                    chip 宽 = 3bp、在 26px 带内 18px 居中；非 CDS 区域不渲染字母（行高恒定占位）
 *   7 引物     18px×2  正向引物在正链碱基上方（箭头朝右）、反向引物在反链碱基下方（箭头朝左）；
 *                    直角梯形 + 斜边延伸小截线，颜色绿色、附引物名；单击框选该引物结合区
 *   8 分隔线   1px 浅灰 + 6px 留白
 *
 * 对齐纪律：所有层的 x 都来自 xInRow()（= metrics.xOf(base) − gutterWidth，
 * gutterWidth 现为纯原点 padding），与碱基列逐列对齐。lineHeight 恒为
 * metrics.lineHeight（字符行高），绝不能把块高 rowHeight 当成 lineHeight
 * （历史 bug：每个碱基继承 99px）。
 */
import Box from '@mui/material/Box';
import { useMemo, useRef } from 'react';

import {
  layoutLinearFeatures,
  layoutInlineEnzymeLabels,
  splitFeatureSpans,
  truncateToWidth,
} from '../../core/geometry';
import { toDisplayBase } from '../../core/coords';
import { orfLabel, type Orf } from '../../core/orfs';
import { complement } from '../../core/seq';
import { gpT } from '../../i18n/gp';
import type { BaseCase, EnzymeSite, Feature, PaintSpan, Primer, Range } from '../../types';
import {
  GP_SEQ,
  gpAaColor,
  gpArrowClip,
  gpFeatureColor,
  gpFeatureColorDark,
  type GpPalette,
} from '../gp/gp';
import SeqBase from './SeqBase';
import { layoutOrfLanes } from './orfLanes';
import { layoutPrimerLanes, PRIMER_SUBLANE_H } from './primerLanes';
import type { SeqLaneMetrics, SeqMetrics } from './seqMetrics';

/**
 * CDS 翻译密码子表：键 = 密码子最左碱基（0-based，序列坐标），值 = 单字母氨基酸
 *（终止密码子为 '*'，含简并碱基为 'X'）。由页面层按每条 CDS 自身读框算好传入。
 */
export type CodonAaMap = ReadonlyMap<number, string>;

/** 概览轨 / 行内共用的酶位点标记（识别序列 <4bp 的酶已在页面层过滤） */
export interface GpEnzymeMark {
  name: string;
  /** 标注列（识别序列起点，0-based） */
  base: number;
  siteStart: number;
  siteEnd: number;
  strand: 1 | -1;
  /** 酶切反应表跳转后强制显示：酶名加粗 */
  emphasis?: boolean;
}

/** 行内酶切位点（同一位点已按名字聚合并保留完整位点信息） */
export interface InlineEnzymeSite {
  base: number;
  names: string[];
  marks: GpEnzymeMark[];
}

/** 画布文本测量（与 FeatureTrack 同一实现） */
let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string, fontSize = 9): number {
  if (typeof document === 'undefined') {
    return text.length * fontSize * 0.6;
  }
  if (measureCtx === null) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  if (measureCtx === null) {
    return text.length * fontSize * 0.6;
  }
  measureCtx.font = `${fontSize}px system-ui, -apple-system, sans-serif`;
  return measureCtx.measureText(text).width;
}

/** 当前点击的酶位点（序列上画切口痕迹用） */
export interface ActiveEnzymeMark {
  site: EnzymeSite;
  overhang: number;
  overhangSeq: string;
}

export interface SeqLineProps {
  startBase: number;
  sequence: string;
  seqLength: number;
  metrics: SeqMetrics;
  colorBases: boolean;
  baseColors: Record<'A' | 'T' | 'G' | 'C' | 'N', string>;
  /** 碱基大小写：大写 / 小写 / 按原始序列 */
  baseCase?: BaseCase;
  selection: Range | null;
  highlight: Range | null;
  hits: ReadonlySet<number>;
  activeHit: number | null;
  /** 搜索 / 引物错配位点（正链坐标） */
  mismatches?: ReadonlySet<number>;
  /** CDS 密码子 → 氨基酸映射（页面层预计算；undefined / 空表 = 翻译行只占位） */
  codonAa?: CodonAaMap;
  colors: {
    gutter: string;
    text: string;
    selection: string;
    highlight: string;
    hit: string;
  };
  /** 本行实际渲染多少个碱基 */
  renderCount: number;
  top: number;
  height: number;
  left?: number;
  // ---- 8 层所需 ----
  palette: GpPalette;
  dark: boolean;
  /** 注释箭头条固定泳道数（决定块高） */
  featureLanes: number;
  /** 各层实际高度（随字号 / 空轨道动态变化） */
  lane: SeqLaneMetrics;
  /** 是否填充翻译行内容（层本身始终占位，保证行等高） */
  showTranslation: boolean;
  primers?: readonly Primer[];
  features?: readonly Feature[];
  /** 当前文档的 ORF 预测结果（ORF 页「在序列模块中显示」开启时传入） */
  orfs?: readonly Orf[];
  /** 当前点击的酶位点：显示识别序列与切口痕迹 */
  activeEnzyme?: ActiveEnzymeMark | null;
  /** 光标所在碱基（不选中碱基，只画一条蓝色竖线） */
  caretBase?: number | null;
  /** 用户着色段（按链 + 区间）；未传 = 不着色 */
  paint?: readonly PaintSpan[];
  /** 甲基化碱基（正链 / 负链，0-based）；未传 = 不加粗 */
  methylated?: { top: ReadonlySet<number>; bottom: ReadonlySet<number> } | null;
  enzymeSites?: readonly InlineEnzymeSite[];
  selectedFeatureId?: string | null;
  /** 酶名双击 → open('enzyme', {...})，anchor 为 viewport 坐标 */
  onEnzymeOpen?: (mark: GpEnzymeMark, anchor: { x: number; y: number }) => void;
  /** 酶名单击 → 快速框选识别序列 + 就近信息卡，anchor 为 viewport 坐标 */
  onEnzymeQuick?: (mark: GpEnzymeMark, anchor: { x: number; y: number }) => void;
  /** 单击特征条 → 框选该特征范围 + 信息泡（不打开编辑器） */
  onFeatureTap?: (feature: Feature, anchor: { x: number; y: number }) => void;
  /** 长按特征条 500ms → 打开特征编辑器，anchor 为 viewport 坐标 */
  onFeatureLongPress?: (feature: Feature, anchor: { x: number; y: number }) => void;
  /** 单击引物箭头 → 只框选该引物结合的一条链序列（bindStart..bindEnd） */
  onPrimerTap?: (primer: Primer, anchor: { x: number; y: number }) => void;
  /** 长按引物箭头 500ms → 打开引物表并定位到该引物（可删除） */
  onPrimerLongPress?: (primer: Primer, anchor: { x: number; y: number }) => void;
  /** 单击 AA chip → 框选对应密码子 3bp */
  onCodonTap?: (range: Range, anchor: { x: number; y: number }) => void;
}

function baseKey(base: string): 'A' | 'T' | 'G' | 'C' | 'N' {
  const upper = base.toUpperCase();
  if (upper === 'A' || upper === 'T' || upper === 'G' || upper === 'C') {
    return upper;
  }
  return 'N';
}

/** 按显示设置转换碱基大小写；原始模式跟随模板碱基的写法 */
function applyBaseCase(value: string, original: string, mode: BaseCase): string {
  if (mode === 'upper') {
    return value.toUpperCase();
  }
  if (mode === 'lower') {
    return value.toLowerCase();
  }
  return original === original.toLowerCase() ? value.toLowerCase() : value.toUpperCase();
}

/** 把一条着色段写进行内颜色数组（跨原点段拆两段处理） */
function fillPaintRow(
  row: Array<string | null>,
  span: PaintSpan,
  startBase: number,
  renderCount: number,
  len: number,
): void {
  const pieces: Array<[number, number]> =
    span.end <= len ? [[span.start, span.end]] : [[span.start, len], [0, span.end - len]];
  for (const [from, to] of pieces) {
    const lo = Math.max(from, startBase);
    const hi = Math.min(to, startBase + renderCount);
    for (let base = lo; base < hi; base += 1) {
      const col = base - startBase;
      if (col >= 0 && col < renderCount) {
        row[col] = span.color;
      }
    }
  }
}

/** 单条序列块（8 层） */
export function SeqLine(props: SeqLineProps): JSX.Element {
  const { metrics, startBase, sequence, seqLength, palette } = props;
  const selection = props.selection;
  const highlight = props.highlight;

  const gutterW = metrics.gutterWidth;
  // 内容宽包含左侧 8px 原点；碱基用 padding-left 对齐到 xOf(base) 的同一坐标系，
  // 这样框选高亮、蓝色手柄、酶名/特征条与碱基逐像素对齐（修复框选错位）。
  const contentW = Math.max(0, metrics.contentWidth);
  /** 特征条长按计时器（500ms → 编辑器入口） */
  const featurePressRef = useRef(0);
  /** 长按已触发标记：触发后的 click（鼠标长按松开）不再当作 tap */
  const featureLongFiredRef = useRef(false);
  /** 引物箭头长按计时器（500ms → 引物表详情） */
  const primerPressRef = useRef(0);
  const primerLongFiredRef = useRef(false);
  /** 酶名单击延时器：350ms 后才开快速卡，双击（detail 2）到达时取消 → 详情 */
  const enzymeQuickTimerRef = useRef(0);
  /** 上一次酶名 tap（触摸设备的 touch click detail 不稳定，自行判双击） */
  const lastEnzTapRef = useRef<{ name: string; t: number } | null>(null);
  /**
   * 内容区相对 x（不含行首坐标列）。越界端点走钳制，避免跨行特征被取模回绕。
   * 注意：base === startBase 时必须返回 metrics.xOf(base)（含 gutter 原点 padding），
   * 否则每行第 1 个碱基的刻度线 / 酶名 / 特征条会整体左移一个 gutter（8px）。
   * 左侧越界（跨行片段的续行）也钳到行首碱基的 x，而不是 0——否则片段会伸进
   * 左侧 8px 原点留白，和该行最左侧碱基不对齐。
   */
  const rowStartX = metrics.xOf(startBase);
  const xInRow = (base: number): number => {
    if (base < startBase) {
      return rowStartX;
    }
    if (base >= startBase + props.renderCount) {
      return contentW;
    }
    return metrics.xOf(base);
  };

  // ---- 注释箭头条：全序列特征与本行取交集，多泳道避让 ----
  const featureLayout = useMemo(() => {
    // 跨原点特征（end > seqLength）拆成「末尾 + 开头」两段，否则序列开头一半的
    // 标注条与标签会整段丢失（pCDFDuet aadA 回归）。
    const items: Array<{
      id: string;
      start: number;
      end: number;
      feature: Feature;
    }> = [];
    for (const feature of props.features ?? []) {
      const spans = splitFeatureSpans(feature, seqLength);
      spans.forEach((span, index) => {
        items.push({
          id: `${feature.id}#${index}`,
          start: span.start,
          end: span.end,
          feature,
        });
      });
    }
    return layoutLinearFeatures(
      items.filter(
        (item) => item.end > startBase && item.start < startBase + props.renderCount,
      ),
      {
        xOf: xInRow,
        width: contentW,
        padding: 0,
        maxLanes: props.featureLanes,
        gap: 3,
        minWidth: 4,
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.features, props.featureLanes, startBase, props.renderCount, metrics.charWidth, metrics.perGroupW, metrics.groupSize, gutterW, contentW, seqLength]);

  /** 酶名与碱基同字号（碱基字号 = charWidth / 0.6） */
  const enzymeFontSize = Math.max(9, metrics.charWidth / 0.6);

  // ---- 酶切标签：同位点聚合 → 行内水平避让 ----
  const enzymeLabels = useMemo(() => {
    const inRow = (props.enzymeSites ?? []).filter(
      (site) => site.base >= startBase && site.base < startBase + props.renderCount,
    );
    return layoutInlineEnzymeLabels(inRow, xInRow, (text) => measureText(text, enzymeFontSize), contentW);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.enzymeSites, startBase, props.renderCount, metrics.charWidth, metrics.perGroupW, metrics.groupSize, gutterW, contentW]);

  const siteByBase = useMemo(() => {
    const map = new Map<number, InlineEnzymeSite>();
    for (const site of props.enzymeSites ?? []) {
      map.set(site.base, site);
    }
    return map;
  }, [props.enzymeSites]);

  // ---- 碱基分组渲染（正向 / 反向互补共用，逐列对齐）----
  // 着色按行预取：上/下链各一份长度 = renderCount 的颜色数组，避免逐碱基扫描全表
  const paintTop = useMemo(() => {
    const row = new Array<string | null>(props.renderCount).fill(null);
    for (const span of props.paint ?? []) {
      if (span.strand !== 1) {
        continue;
      }
      fillPaintRow(row, span, startBase, props.renderCount, seqLength);
    }
    return row;
  }, [props.paint, props.renderCount, startBase, seqLength]);

  const paintBottom = useMemo(() => {
    const row = new Array<string | null>(props.renderCount).fill(null);
    for (const span of props.paint ?? []) {
      if (span.strand !== -1) {
        continue;
      }
      fillPaintRow(row, span, startBase, props.renderCount, seqLength);
    }
    return row;
  }, [props.paint, props.renderCount, startBase, seqLength]);

  const renderStrand = (resolve: (index: number) => string, isTop: boolean): JSX.Element[] => {
    const paintRow = isTop ? paintTop : paintBottom;
    const groups: JSX.Element[] = [];
    for (let groupStart = 0; groupStart < props.renderCount; groupStart += metrics.groupSize) {
      const groupChars: JSX.Element[] = [];
      for (let i = 0; i < metrics.groupSize; i += 1) {
        const col = groupStart + i;
        const index = startBase + col;
        if (index >= seqLength) {
          break;
        }
        const base = resolve(index);
        const key = baseKey(base);
        const selected =
          selection !== null && index >= selection.start && index < selection.end;
        const highlighted =
          !selected && highlight !== null && index >= highlight.start && index < highlight.end;
        const hit = isTop && props.hits.has(index);
        const mismatch = isTop && props.mismatches?.has(index) === true;
        groupChars.push(
          <SeqBase
            key={`${isTop ? 'top' : 'bot'}-${index}`}
            base={base}
            charWidth={metrics.charWidth}
            color={props.colorBases && isTop ? props.baseColors[key] : props.colors.text}
            paint={paintRow[col] ?? null}
            methylated={
              isTop
                ? props.methylated?.top.has(index) === true
                : props.methylated?.bottom.has(index) === true
            }
            selected={selected}
            highlighted={highlighted}
            hit={hit}
            mismatch={mismatch}
            active={props.activeHit === index}
            muted={key === 'N'}
            selectionColor={props.colors.selection}
            highlightColor={props.colors.highlight}
            hitColor={props.colors.hit}
          />,
        );
      }
      if (groupChars.length === 0) {
        break;
      }
      groups.push(
        <Box
          component="span"
          key={`${isTop ? 'top' : 'bot'}-g${groupStart}`}
          sx={{ display: 'inline-block', mr: `${metrics.groupGap}px` }}
        >
          {groupChars}
        </Box>,
      );
    }
    return groups;
  };

  // 碱基大小写：默认随原始文件，可在顶栏 / 显示设置切大写 / 小写
  const baseCase = props.baseCase ?? 'original';
  const topStrand = renderStrand(
    (index) => applyBaseCase(sequence[index] ?? 'N', sequence[index] ?? 'N', baseCase),
    true,
  );
  const bottomStrand = renderStrand(
    (index) =>
      applyBaseCase(
        complement(sequence[index] ?? 'N'),
        sequence[index] ?? 'N',
        baseCase,
      ),
    false,
  );

  // ---- 2 刻度尺：细横线 + 每 10bp 长竖刻 / 每 5bp 短竖刻 + 长刻上方坐标数字 ----
  const rulerLastBase = Math.min(startBase + props.renderCount, seqLength) - 1;
  // 横线右端 = 最后一个渲染碱基的右缘（与碱基最右端平齐），左端 = 行内第一个碱基 x
  const rulerRight =
    props.renderCount > 0 && rulerLastBase >= startBase
      ? xInRow(rulerLastBase) + metrics.charWidth
      : 0;
  const ticks: JSX.Element[] = [];
  const tickNumbers: JSX.Element[] = [];
  for (let col = 0; col < props.renderCount; col += 1) {
    const index = startBase + col;
    if (index >= seqLength) {
      break;
    }
    const mod = index % 10;
    if (mod !== 0 && mod !== 5) {
      continue;
    }
    const tall = mod === 0;
    // 刻度线对齐到碱基字符中心（碱基在单元格内居中），而不是单元格左边界；
    // 这样数字/竖刻与上方碱基逐列平直。
    const x = xInRow(index) + metrics.charWidth / 2;
    ticks.push(
      <Box
        key={`tick-${index}`}
        sx={{
          position: 'absolute',
          left: x,
          // 数字区 top 0（lineHeight 11 → 底 11）；横线 y=20：两者间距 9px ≥ 4px，
          // 任何字号下都不重叠。竖刻穿过横线居中：长刻 11px → top 14.5（center 20 ± 5.5），
          // 短刻 6px → top 17（center 20 ± 3）
          top: tall ? 14.5 : 17,
          // 历史 bug：MUI 对数字 1 解释异常，刻度线必须写 '1px' 字符串
          width: '1px',
          height: tall ? '11px' : '6px',
          bgcolor: palette.tick,
          opacity: tall ? 0.9 : 0.55,
        }}
      />,
    );
    // 坐标数字直接标在长刻上方（1-based，无独立行号行）
    if (tall) {
      // 以刻度为中心；最后一个贴右边缘防溢出
      const isLast = index === Math.min(startBase + props.renderCount, seqLength) - 1;
      tickNumbers.push(
        <Box
          component="span"
          key={`ticknum-${index}`}
          sx={{
            position: 'absolute',
            left: x,
            top: 0,
            fontSize: 9,
            lineHeight: '11px',
            color: palette.sub,
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
            fontFamily: 'var(--gp-font-ui)',
            transform: isLast ? 'translateX(-100%)' : 'translateX(-50%)',
          }}
        >
          {toDisplayBase(index, seqLength)}
        </Box>,
      );
    }
  }

  // ---- 4 酶切标注：红色 ▲ + 红色小字酶名（18px 带：▲8 + 名字单行，多酶 +N 后缀）----
  const enzymeNodes: JSX.Element[] = enzymeLabels.map((label) => {
    const site = siteByBase.get(label.base);
    const marks = site?.marks ?? [];
    // 18px 带只放得下一行名字：同列多酶合并为「名 +N」后缀，避免裁切
    const first = marks[0];
    const nameText =
      first === undefined
        ? ''
        : marks.length > 1
          ? `${first.name} +${marks.length - 1}`
          : first.name;
    return (
      <Box
        key={`enz-${label.base}`}
        sx={{ position: 'absolute', left: label.x, top: 0 }}
      >
        <Box
          component="span"
          sx={{
            display: 'block',
            fontSize: Math.max(8, enzymeFontSize * 0.7),
            lineHeight: `${Math.max(8, enzymeFontSize * 0.75)}px`,
            color: palette.red,
            transform: 'translateX(-1px)',
          }}
        >
          ▲
        </Box>
        {label.showText && first !== undefined && (
          <Box
            component="span"
            role="button"
            // 不让选区系统接管 pointerdown（begin 重建节点会吞掉 click）
            onPointerDown={(event: React.PointerEvent<HTMLSpanElement>) => {
              event.stopPropagation();
            }}
            // 单击 → 延时 350ms 开快速卡；双击（detail 2，或 320ms 内同酶二次 tap）→
            // 取消挂起的快速卡并打开详情（触摸设备 click.detail 不可靠，故双重判定）
            onClick={(event: React.MouseEvent<HTMLSpanElement>) => {
              const anchor = { x: event.clientX, y: event.clientY };
              const now = Date.now();
              const last = lastEnzTapRef.current;
              const isDouble =
                event.detail === 2 ||
                (last !== null && last.name === first.name && now - last.t < 320);
              lastEnzTapRef.current = { name: first.name, t: now };
              if (isDouble) {
                if (enzymeQuickTimerRef.current !== 0) {
                  window.clearTimeout(enzymeQuickTimerRef.current);
                  enzymeQuickTimerRef.current = 0;
                }
                props.onEnzymeOpen?.(first, anchor);
              } else {
                if (enzymeQuickTimerRef.current !== 0) {
                  window.clearTimeout(enzymeQuickTimerRef.current);
                }
                enzymeQuickTimerRef.current = window.setTimeout(() => {
                  enzymeQuickTimerRef.current = 0;
                  props.onEnzymeQuick?.(first, anchor);
                }, 350);
              }
            }}
            sx={{
              display: 'block',
              fontSize: enzymeFontSize,
              lineHeight: `${enzymeFontSize + 1}px`,
              color: palette.red,
              // 酶切反应表跳转：参与反应的酶强制加粗
              fontWeight: marks.some((mark) => mark.emphasis === true) ? 700 : undefined,
              whiteSpace: 'nowrap',
              cursor:
                props.onEnzymeOpen || props.onEnzymeQuick ? 'pointer' : 'default',
              fontFamily: 'var(--gp-font-ui)',
            }}
          >
            {nameText}
          </Box>
        )}
      </Box>
    );
  });

  // ---- 5 注释箭头条：gpFeatureColor + gpArrowClip + 居中深色特征名 ----
  // 交互：tap → 框选该特征范围 + 信息泡；长按 500ms → 特征编辑器。
  // pointerdown 一律 stopPropagation，不让选区系统接管（否则 click 会被吞）。
  const featureNodes: JSX.Element[] = featureLayout.bars.map((bar) => {
    // 硬约束：LinearFeatureBar<Item> 的结构是 { item, lane, x1, x2 }，取特征必须写 bar.item.feature
    const feature = bar.item.feature;
    const width = Math.max(4, bar.x2 - bar.x1);
    // strand 0（无方向）→ 平头矩形；±1 → 箭头
    const strand: 1 | -1 | 0 = feature.strand === 0 ? 0 : feature.strand === -1 ? -1 : 1;
    const fill =
      feature.color ||
      (props.dark
        ? gpFeatureColorDark(feature.type, feature.strand)
        : gpFeatureColor(feature.type, feature.strand));
    const active = feature.id === props.selectedFeatureId;
    const label = truncateToWidth(feature.name, Math.max(0, width - 10), measureText);
    return (
      <Box
        key={bar.item.id}
        role="button"
        tabIndex={0}
        onPointerDown={(event: React.PointerEvent<HTMLDivElement>) => {
          event.stopPropagation();
          const point = { x: event.clientX, y: event.clientY };
          featureLongFiredRef.current = false;
          if (featurePressRef.current !== 0) {
            window.clearTimeout(featurePressRef.current);
          }
          if (props.onFeatureLongPress !== undefined) {
            featurePressRef.current = window.setTimeout(() => {
              featurePressRef.current = 0;
              featureLongFiredRef.current = true;
              props.onFeatureLongPress?.(feature, point);
            }, 500);
          }
        }}
        onPointerUp={() => {
          // 未满 500ms 抬起 → 取消长按，交给 click（tap）
          if (featurePressRef.current !== 0 && !featureLongFiredRef.current) {
            window.clearTimeout(featurePressRef.current);
            featurePressRef.current = 0;
          }
        }}
        onPointerLeave={() => {
          if (featurePressRef.current !== 0 && !featureLongFiredRef.current) {
            window.clearTimeout(featurePressRef.current);
            featurePressRef.current = 0;
          }
        }}
        onClick={(event) => {
          // 长按刚触发过（鼠标长按松开也会出 click）：不当作 tap
          if (featureLongFiredRef.current) {
            featureLongFiredRef.current = false;
            return;
          }
          props.onFeatureTap?.(feature, { x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            props.onFeatureTap?.(feature, { x: 0, y: 0 });
          }
        }}
        title={feature.name}
        sx={{
          position: 'absolute',
          left: bar.x1,
          top: bar.lane * props.lane.featureH + 2,
          width,
          height: Math.max(6, props.lane.featureH - 4),
          bgcolor: fill,
          clipPath: gpArrowClip(strand, 8),
          opacity: props.selectedFeatureId != null && !active ? 0.62 : 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: '4px',
          cursor: 'pointer',
        }}
      >
        {width > 26 && (
          <Box
            component="span"
            sx={{
              fontSize: 9,
              lineHeight: '12px',
              color: palette.text,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {label.text}
          </Box>
        )}
      </Box>
    );
  });

  // ---- 6 翻译行：只翻译 CDS 区域，每密码子一个彩色 chip（Benchling 风格）----
  // 行高恒为 GP_TRANSLATION_H（22px，虚拟列表要求行等高）：无 CDS 覆盖的碱基不渲染
  // 字母，空行照常占位。chip 高 18px 在带内居中（top 2）；字母 fontSize 12 粗体基本填满。
  // 跨行密码子按 Benchling 式拆分：本行只有 1~2 个碱基时，chip 宽度只覆盖这几个碱基；
  // 行尾残段字母靠右，下一行行首残段字母靠左。
  // 点击 chip → 框选该密码子 3bp。
  const aaNodes: JSX.Element[] = [];
  const codonAa = props.codonAa;
  if (props.showTranslation && codonAa !== undefined && codonAa.size > 0) {
    const rowEnd = Math.min(seqLength, startBase + props.renderCount);
    const scanFrom = Math.max(0, startBase - 2);
    for (let key = scanFrom; key < rowEnd; key += 1) {
      const aa = codonAa.get(key);
      if (aa === undefined) {
        continue;
      }
      const codonEnd = key + 3;
      const visStart = Math.max(key, startBase);
      const visEnd = Math.min(codonEnd, rowEnd);
      if (visEnd <= visStart) {
        continue;
      }
      const full = visStart === key && visEnd === codonEnd;
      const left = xInRow(visStart);
      // 行尾残段：右边界取最后一个碱基的右缘，避免用到 contentW 的 +2 余量
      const right = visEnd >= rowEnd ? xInRow(visEnd - 1) + metrics.charWidth : xInRow(visEnd);
      const width = Math.max(metrics.charWidth * 0.9, right - left + (full ? 0.5 : 0));
      const isStop = aa === '*';
      // 终止密码子 / 未知简并 → 灰 chip；字母深色粗体居中，深色模式下用更深的字色保持可读
      const chipBg = gpAaColor(aa);
      const letterColor = props.dark ? '#172033' : '#1F2937';
      // 行尾残段（key 在本行、密码子延续到下一行）→ 靠右；行首残段 → 靠左
      const headFragment = key < startBase;
      const tailFragment = key >= startBase && codonEnd > rowEnd;
      aaNodes.push(
        <Box
          key={`aa-${key}-${visStart}`}
          component="span"
          title={isStop ? 'Stop' : aa}
          role="button"
          // 不让选区系统接管 pointerdown
          onPointerDown={(event: React.PointerEvent<HTMLSpanElement>) => {
            event.stopPropagation();
          }}
          onClick={(event: React.MouseEvent<HTMLSpanElement>) => {
            props.onCodonTap?.(
              { start: key, end: Math.min(seqLength, key + 3) },
              { x: event.clientX, y: event.clientY },
            );
          }}
          sx={{
            position: 'absolute',
            left,
            top: 2,
            width,
            height: 18,
            borderRadius: '3px',
            bgcolor: chipBg,
            display: 'flex',
            alignItems: 'center',
            justifyContent: full ? 'center' : headFragment ? 'flex-start' : 'flex-end',
            pl: headFragment ? '2px' : 0,
            pr: tailFragment ? '2px' : 0,
            boxSizing: 'border-box',
            // 字母加大填满 chip：固定 12px（chip 高 18px，上下各留 ~2-3px），随缩放不缩水
            fontSize: 12,
            lineHeight: '14px',
            color: letterColor,
            fontWeight: 700,
            overflow: 'hidden',
            cursor: 'pointer',
          }}
        >
          {isStop ? '×' : aa}
        </Box>,
      );
    }
  }

  // ---- 7 引物：正向在正链碱基上方、反向在反链碱基下方 ----
  // 形状 = 直角梯形，斜边统一「左上 → 右下」；方向靠斜边延伸的细线表示：
  // 正向沿斜边向左上方伸出一小段，反向沿斜边向右下方伸出一小段（均为绿色）。
  const primerFwdNodes: JSX.Element[] = [];
  const primerRevNodes: JSX.Element[] = [];
  const primerFwdH = props.lane.primerFwdH;
  const primerRevH = props.lane.primerRevH;
  // 与 SequencePage 的行高计算共用同一个布局函数：重叠的引物一层叠一层
  const primerLaneLayout = layoutPrimerLanes(
    props.primers ?? [],
    startBase,
    startBase + props.renderCount,
    props.metrics.charWidth,
    (base) => xInRow(base),
  );
  for (const { primer, forward, lane } of primerLaneLayout.items) {
    const x1 = xInRow(primer.bindStart);
    const x2 = xInRow(primer.bindEnd);
    const width = Math.max(10, x2 - x1);
    // 引物颜色与图谱 / 引物表统一：优先使用引物自身颜色
    const primerColor = primer.color || palette.greenBar;
    const barH = 6;
    // 斜边水平跨度：引物太窄时收一点，保证箭头不压住引物名
    const head = Math.min(5, Math.max(3, width * 0.4));
    // 子泳道：正向从碱基往上叠，反向从碱基往下叠
    const sideH = forward ? primerFwdH : primerRevH;
    const barTop = forward
      ? primerFwdH - lane * PRIMER_SUBLANE_H - barH
      : lane * PRIMER_SUBLANE_H;
    const labelTop = forward ? barTop - 12 : barTop + barH + 2;
    const path = forward
      ? `M0,${barTop + barH} L0,${barTop} L${width - head},${barTop} L${width},${barTop + barH} Z`
      : `M0,${barTop} L${width},${barTop} L${width},${barTop + barH} L${head},${barTop + barH} Z`;
    // 绿色细线覆盖整条斜边并沿斜边延伸：斜边与延伸线同一条笔画、同宽，交界处无凸起
    const norm = Math.hypot(head, barH) || 1;
    const ux = head / norm;
    const uy = barH / norm;
    const ext = 7;
    const into = 1.5;
    const tail = forward
      ? {
          x1: width - ux * into,
          y1: barTop + barH - uy * into,
          x2: width - head - ux * ext,
          y2: barTop - uy * ext,
        }
      : {
          x1: ux * into,
          y1: barTop + uy * into,
          x2: head + ux * ext,
          y2: barTop + barH + uy * ext,
        };
    const hitPointerDown = (event: React.PointerEvent<HTMLElement>): void => {
      event.stopPropagation();
      const point = { x: event.clientX, y: event.clientY };
      primerLongFiredRef.current = false;
      if (primerPressRef.current !== 0) {
        window.clearTimeout(primerPressRef.current);
      }
      if (props.onPrimerLongPress !== undefined) {
        primerPressRef.current = window.setTimeout(() => {
          primerPressRef.current = 0;
          primerLongFiredRef.current = true;
          props.onPrimerLongPress?.(primer, point);
        }, 500);
      }
    };
    const hitPointerUp = (): void => {
      if (primerPressRef.current !== 0 && !primerLongFiredRef.current) {
        window.clearTimeout(primerPressRef.current);
        primerPressRef.current = 0;
      }
    };
    const hitPointerLeave = (): void => {
      if (primerPressRef.current !== 0 && !primerLongFiredRef.current) {
        window.clearTimeout(primerPressRef.current);
        primerPressRef.current = 0;
      }
    };
    const hitClick = (event: React.MouseEvent<HTMLElement>): void => {
      event.stopPropagation();
      // 长按刚触发过：不再当作单击框选
      if (primerLongFiredRef.current) {
        primerLongFiredRef.current = false;
        return;
      }
      props.onPrimerTap?.(primer, { x: event.clientX, y: event.clientY });
    };
    const node = (
      <Box
        key={primer.id}
        sx={{
          position: 'absolute',
          left: x1,
          top: 0,
          width,
          height: sideH,
          // 只有实际画出的引物条 / 名称可点，避免整条泳道的透明盒子抢走
          // 其他重叠引物的点击（点到谁就选谁）
          pointerEvents: 'none',
        }}
      >
        <Box
          component="svg"
          viewBox={`0 0 ${width + 4} ${sideH}`}
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: width + 4,
            height: sideH,
            display: 'block',
            overflow: 'visible',
            pointerEvents: 'none',
          }}
        >
          <path d={path} fill={primerColor} />
          <line
            x1={tail.x1}
            y1={tail.y1}
            x2={tail.x2}
            y2={tail.y2}
            stroke={primerColor}
            strokeWidth={1.2}
            strokeLinecap="round"
          />
        </Box>
        <Box
          role="button"
          tabIndex={0}
          title={`${primer.name} · ${forward ? "5′→3′" : gpT('gp.seq.primerReverse', "5′→3′（反向）", "5′→3′ (reverse)")}`}
          onPointerDown={hitPointerDown}
          onPointerUp={hitPointerUp}
          onPointerLeave={hitPointerLeave}
          onClick={hitClick}
          sx={{
            position: 'absolute',
            left: 0,
            top: barTop - 2,
            width: Math.max(10, width),
            height: barH + 4,
            cursor:
              props.onPrimerTap === undefined && props.onPrimerLongPress === undefined
                ? 'default'
                : 'pointer',
            pointerEvents: 'auto',
          }}
        />
        <Box
          component="span"
          onPointerDown={hitPointerDown}
          onPointerUp={hitPointerUp}
          onPointerLeave={hitPointerLeave}
          onClick={hitClick}
          sx={{
            position: 'absolute',
            // 反向引物的斜边延伸线在左下，引物名右移让开
            left: forward ? 0 : Math.min(12, Math.max(0, width - 8)),
            top: labelTop,
            fontSize: 8.5,
            lineHeight: '10px',
            fontWeight: 700,
            color: primerColor,
            whiteSpace: 'nowrap',
            fontFamily: 'var(--gp-font-ui)',
            cursor:
              props.onPrimerTap === undefined && props.onPrimerLongPress === undefined
                ? 'default'
                : 'pointer',
            pointerEvents: 'auto',
          }}
        >
          {primer.name}
        </Box>
      </Box>
    );
    (forward ? primerFwdNodes : primerRevNodes).push(node);
  }

  // ---- ORF 轨道：ORF 页「在序列模块中显示」开启时画出预测区间 ----
  // 同一行内相互重叠的 ORF 分到不同泳道（行高由页面层按泳道数计算）
  const orfLayout = layoutOrfLanes(
    props.orfs ?? [],
    startBase,
    startBase + props.renderCount,
    seqLength,
  );
  const orfNodes: JSX.Element[] = [];
  for (const item of orfLayout.items) {
    const orf = item.orf;
    const from = item.from;
    const to = item.to;
    const x1 = xInRow(from);
    const x2 = xInRow(to);
    const width = Math.max(4, x2 - x1);
    const label = orfLabel(orf);
    orfNodes.push(
      <Box
        key={`orf-${orf.start}-${orf.strand}-${item.from}-${item.lane}`}
        title={`${label} · ${orf.aaLength} aa`}
        sx={{
          position: 'absolute',
          left: x1,
          top: 1 + item.lane * 14,
          width,
          height: 10,
          bgcolor: orf.strand === -1 ? palette.blueBar : palette.greenBar,
          opacity: 0.72,
          clipPath: gpArrowClip(orf.strand === -1 ? -1 : 1, 6),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {width > 48 && (
          <Box
            component="span"
            sx={{
              fontSize: 8.5,
              lineHeight: '10px',
              fontWeight: 700,
              color: palette.text,
              whiteSpace: 'nowrap',
            }}
          >
            {truncateToWidth(label, width - 10, measureText).text}
          </Box>
        )}
      </Box>,
    );
  }

  const strandFontSize = metrics.charWidth / 0.6;

  return (
    <Box
      sx={{
        position: 'absolute',
        top: props.top,
        left: props.left ?? 0,
        width: '100%',
        height: props.height,
        display: 'flex',
        alignItems: 'flex-start',
        fontFamily: 'var(--gp-font-mono)',
        fontSize: strandFontSize,
        lineHeight: `${props.lane.strandH}px`,
        whiteSpace: 'nowrap',
        userSelect: 'none',
      }}
    >
      {/* ：无左侧行号列，gutterWidth 只是原点 padding（数字并入刻度尺） */}
      <Box sx={{ flex: '0 0 auto', width: contentW, position: 'relative' }}>
        {/* 1 刻度尺（坐标数字 / 刻度在碱基上方） */}
        <Box sx={{ position: 'relative', height: props.lane.rulerH, width: contentW, overflow: 'hidden' }}>
          {tickNumbers}
          <Box
            sx={{
              position: 'absolute',
              left: gutterW,
              top: 20,
              width: `${Math.max(0, rulerRight - gutterW)}px`,
              height: '1px',
              bgcolor: palette.tick,
              opacity: 0.45,
            }}
          />
          {ticks}
        </Box>

        {/* 1.5 正向引物泳道（在正链碱基上方，箭头朝右；无引物 → 层高 0） */}
        {props.lane.primerFwdH > 0 && (
          <Box sx={{ position: 'relative', height: props.lane.primerFwdH, width: contentW, overflow: 'hidden' }}>
            {primerFwdNodes}
          </Box>
        )}

        {/* 2 正向链（小写黑色，碱基连排） */}
        <Box
          component="span"
          sx={{
            display: 'block',
            height: props.lane.strandH,
            overflow: 'hidden',
            pl: `${gutterW}px`,
            boxSizing: 'border-box',
          }}
        >
          {topStrand}
        </Box>

        {/* 3 反向互补链（小写黑色，逐列对齐） */}
        <Box
          component="span"
          sx={{
            display: 'block',
            height: props.lane.reverseH,
            overflow: 'hidden',
            pl: `${gutterW}px`,
            boxSizing: 'border-box',
          }}
        >
          {bottomStrand}
        </Box>

        {/* 3.2 反向引物泳道（在反链碱基下方，箭头朝左；无引物 → 层高 0） */}
        {props.lane.primerRevH > 0 && (
          <Box sx={{ position: 'relative', height: props.lane.primerRevH, width: contentW, overflow: 'hidden' }}>
            {primerRevNodes}
          </Box>
        )}

        {/* 3.5 光标：轻点不选中碱基，只画一条贯穿双链的蓝色竖线 */}
        {props.caretBase !== null &&
          props.caretBase !== undefined &&
          props.caretBase >= startBase &&
          props.caretBase < startBase + props.renderCount && (
            <Box
              sx={{
                position: 'absolute',
                // 光标落在碱基之间的缝隙（该碱基左缘），而不是碱基正中间；
                // 只贯穿两条碱基链（引物泳道区域不画）
                left: xInRow(props.caretBase) - 1,
                top: props.lane.rulerH + props.lane.primerFwdH - 2,
                width: 2,
                height: Math.max(
                  12,
                  props.lane.strandH + props.lane.reverseH + 4,
                ),
                bgcolor: palette.blue,
                borderRadius: '1px',
                zIndex: 5,
                pointerEvents: 'none',
              }}
            />
          )}

        {/* 4 酶切位点标注（无位点 → 层高 0，不再留白） */}
        {props.lane.enzymeH > 0 && (
          <Box sx={{ position: 'relative', height: props.lane.enzymeH, width: contentW, overflow: 'hidden' }}>
            {enzymeNodes}
          </Box>
        )}

        {/* 4.5 当前点击酶的切口痕迹：实线 + 折线（平末端为一条直线） */}
        {props.activeEnzyme !== null && props.activeEnzyme !== undefined && (
          (() => {
            const active = props.activeEnzyme;
            const site = active.site;
            const inRow =
              (site.siteEnd > startBase && site.siteStart < startBase + props.renderCount) ||
              (site.cutTop >= startBase && site.cutTop < startBase + props.renderCount) ||
              (site.cutBottom >= startBase && site.cutBottom < startBase + props.renderCount);
            if (!inRow) {
              return null;
            }
            const topX = xInRow(site.cutTop);
            const bottomX = xInRow(site.cutBottom);
            const cutLabel =
              active.overhang === 0
                ? gpT('gp.seq.blunt', '平末端', 'Blunt end')
                : active.overhang < 0
                  ? gpT('gp.seq.overhang5', `5′突出 ${Math.abs(active.overhang)} nt`, `5′ overhang ${Math.abs(active.overhang)} nt`)
                  : gpT('gp.seq.overhang3', `3′突出 ${active.overhang} nt`, `3′ overhang ${active.overhang} nt`);
            const pathH =
              props.lane.rulerH +
              props.lane.primerFwdH +
              props.lane.strandH +
              props.lane.reverseH;
            const ruleY = props.lane.rulerH + props.lane.primerFwdH;
            const strandBottomY = ruleY + props.lane.strandH;
            const reverseBottomY = strandBottomY + props.lane.reverseH;
            return (
              <>
                {/* 实线折线：上链切口 → 横向错位 → 下链切口 */}
                <Box
                  component="svg"
                  viewBox={`0 0 ${contentW} ${pathH}`}
                  preserveAspectRatio="none"
                  sx={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: contentW,
                    height: pathH,
                    pointerEvents: 'none',
                    zIndex: 6,
                    overflow: 'visible',
                  }}
                >
                  <path
                    d={`M ${topX} ${ruleY - 3} L ${topX} ${strandBottomY} L ${bottomX} ${strandBottomY} L ${bottomX} ${reverseBottomY}`}
                    fill="none"
                    stroke={palette.red}
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <circle cx={topX} cy={ruleY - 3} r={2.4} fill={palette.red} />
                </Box>
                <Box
                  sx={{
                    position: 'absolute',
                    left: topX + 4,
                    top: 0,
                    px: 0.35,
                    borderRadius: '3px',
                    bgcolor: palette.surface,
                    color: palette.red,
                    fontSize: 9,
                    lineHeight: '11px',
                    whiteSpace: 'nowrap',
                    zIndex: 7,
                    pointerEvents: 'none',
                  }}
                >
                  {cutLabel}
                </Box>
              </>
            );
          })()
        )}

        {/* 5 注释箭头条（多泳道；无注释 → 层高 0） */}
        {props.lane.featureH > 0 && (
          <Box
            sx={{
              position: 'relative',
              height: props.lane.featureH * props.featureLanes,
              width: contentW,
              overflow: 'hidden',
            }}
          >
            {featureNodes}
          </Box>
        )}

        {/* 5.5 ORF 预测轨道（无结果 / 未开启 → 层高 0） */}
        {props.lane.orfH > 0 && (
          <Box
            sx={{
              position: 'relative',
              height: props.lane.orfH,
              width: contentW,
              overflow: 'hidden',
            }}
          >
            {orfNodes}
          </Box>
        )}

        {/* 6 翻译行（只覆盖 CDS 区域；无氨基酸 → 层高 0） */}
        {props.lane.translationH > 0 && (
          <Box sx={{ position: 'relative', height: props.lane.translationH, width: contentW, overflow: 'hidden' }}>
            {aaNodes}
          </Box>
        )}

        {/* 8 块底 1px 浅灰分隔线 + 留白 */}
        <Box
          sx={{
            height: 1 + props.lane.blockGap,
            borderTop: `1px solid ${palette.border}`,
          }}
        />
      </Box>
    </Box>
  );
}

export default SeqLine;

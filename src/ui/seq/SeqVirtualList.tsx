/**
 * 序列虚拟列表（GenePad 8 层块状布局的行虚拟化）。
 *
 * - 多行：行虚拟化，容器总高 = totalLines × rowHeight，只渲染可见行 ± 2
 * - 单行：横向虚拟化（保留，工具栏移除后默认不走此分支）
 * - 选区：多行走 usePointerSelect，单行用同一套「固定端 + 移动端」模型
 * - 橙黄高亮：按「每行选区子区间」算 fillRects，交给 SelectionOverlay 画在碱基之下
 * - 分层：碱基行容器 zIndex:1，SelectionOverlay 橙黄 zIndex:0 / 蓝手柄 zIndex:2
 */
import Box from '@mui/material/Box';
import { forwardRef, useCallback, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';

import type {
  BaseCase,
  Feature,
  PaintSpan,
  Primer,
  Range,
  SeqLayout,
  SeqViewMode,
} from '../../types';
import { GP_SEQ, type GpPalette } from '../genepad/gp';
import { usePointerSelect } from '../hooks/usePointerSelect';
import { computeVariableVirtualWindow } from '../hooks/useVirtualWindow';
import { gpLaneMetrics } from './seqMetrics';
import SelectionOverlay, { type GpFillRect } from './SelectionOverlay';
import SeqLine, {
  type ActiveEnzymeMark,
  type CodonAaMap,
  type GpEnzymeMark,
  type InlineEnzymeSite,
} from './SeqLine';
import { makeSeqMetrics, type SeqLaneMetrics, type SeqMetrics } from './seqMetrics';

export interface SeqVirtualListHandle {
  /** 滚动到指定碱基（0-based）并保证可见 */
  scrollToBase: (base: number) => void;
  getScrollTop: () => number;
}

export interface SeqVirtualListColors {
  gutter: string;
  text: string;
  selection: string;
  highlight: string;
  hit: string;
  handle: string;
}

export interface SeqVirtualListProps {
  sequence: string;
  seqLength: number;
  layout: SeqLayout;
  /** 每行占用高度（GenePad 8 层块高 = gpRowHeight） */
  rowHeight: number;
  mode: SeqViewMode;
  colorBases: boolean;
  /** 碱基大小写显示 */
  baseCase?: BaseCase;
  baseColors: Record<'A' | 'T' | 'G' | 'C' | 'N', string>;
  selection: Range | null;
  highlight: Range | null;
  hits: readonly number[];
  activeHit: number | null;
  /** 搜索 / 引物错配位点（正链坐标） */
  mismatches?: ReadonlySet<number>;
  /** CDS 密码子 → 氨基酸映射（页面层预计算，传给每行 SeqLine） */
  codonAa?: CodonAaMap;
  /** 碱基着色段（按链 + 区间） */
  paint?: readonly PaintSpan[];
  /** 甲基化碱基（正链 / 负链，加粗显示） */
  methylated?: { top: ReadonlySet<number>; bottom: ReadonlySet<number> } | null;
  containerRef: React.RefObject<HTMLDivElement>;
  onScrollTop: (top: number) => void;
  /** 滚动容器实际内容宽（ResizeObserver 上报，页面用它算 layout 避免滚动条裁切） */
  onViewportWidth?: (width: number) => void;
  onSelect: (range: Range | null) => void;
  onDraggingChange: (dragging: boolean) => void;
  selectionEnabled: boolean;
  colors: SeqVirtualListColors;
  // ---- GenePad 8 层 ----
  palette: GpPalette;
  dark: boolean;
  featureLanes: number;
  /** 每行实际层高（随字号 / 该行是否有酶切·注释·翻译·引物变化） */
  lanes: readonly SeqLaneMetrics[];
  showTranslation: boolean;
  primers?: readonly Primer[];
  features?: readonly Feature[];
  /** ORF 预测结果（序列页 ORF 轨道） */
  orfs?: readonly import('../../core/orfs').Orf[];
  /** 当前点击的酶位点（识别序列 + 切口痕迹） */
  activeEnzyme?: ActiveEnzymeMark | null;
  enzymeSites?: readonly InlineEnzymeSite[];
  selectedFeatureId?: string | null;
  /** 单击特征条 → 框选该特征范围 + 信息泡（不打开编辑器） */
  onFeatureTap?: (feature: Feature, anchor: { x: number; y: number }) => void;
  /** 长按特征条 500ms → 特征编辑器 */
  onFeatureLongPress?: (feature: Feature, anchor: { x: number; y: number }) => void;
  /** 单击引物箭头 → 只框选该引物结合的一条链序列 */
  onPrimerTap?: (primer: Primer, anchor: { x: number; y: number }) => void;
  /** 长按引物箭头 500ms → 打开引物表并定位到该引物 */
  onPrimerLongPress?: (primer: Primer, anchor: { x: number; y: number }) => void;
  /** 单击 AA chip → 框选对应密码子 3bp */
  onCodonTap?: (range: Range, anchor: { x: number; y: number }) => void;
  /** 酶名双击 → open('enzyme', {...})，anchor 为 viewport 坐标 */
  onEnzymeOpen?: (mark: GpEnzymeMark, anchor: { x: number; y: number }) => void;
  /** 酶名单击 → 快速框选识别序列 + 就近信息卡，anchor 为 viewport 坐标 */
  onEnzymeQuick?: (mark: GpEnzymeMark, anchor: { x: number; y: number }) => void;
  /** 长按 500ms → (range, viewport point) */
  onLongPress?: (range: Range, point: { x: number; y: number }) => void;
  /** 长按菜单弹出后手指继续拖动 → 关闭菜单，接着延长选区 */
  onLongPressCancel?: () => void;
  /** 选区锚点（viewport 坐标），供 SelectionBubble 定位 */
  onSelectionAnchor?: (point: { x: number; y: number }) => void;
  /** 轻点放光标（不选中碱基）；传了就替代旧的 1bp 选区行为 */
  onCaret?: (base: number) => void;
  /** 轻点空白处（未命中碱基、未拖动）→ 清除特征/引物高亮 */
  onBlankTap?: () => void;
  /** 光标所在碱基（null = 不显示光标） */
  caretBase?: number | null;
  /** 橙黄选区高亮色（gpPalette.selection） */
  selectionFill?: string;
}

/** 单行模式左右各多渲染的字符数 */
const SINGLE_OVERSCAN = 30;

/**
 * 选区高亮矩形：覆盖正向链 + 刻度 + 反向链，按行切段（跨行选区不画成一个大包围盒）。
 * 坐标系与 SelectionOverlay 的 posOf 一致（相对内容内层 Box）。
 */
function computeFillRects(
  range: Range | null,
  seqLength: number,
  metrics: SeqMetrics,
  lanes?: readonly SeqLaneMetrics[],
): GpFillRect[] {
  if (range === null || seqLength <= 0) {
    return [];
  }
  const s = Math.max(0, Math.min(range.start, seqLength - 1));
  const e = Math.max(s + 1, Math.min(range.end, seqLength));
  const bpl = metrics.basesPerLine;
  // 行号行已删除：选区带直接从正向链顶部开始
  const bandTop = 0;
  const out: GpFillRect[] = [];
  const firstLine = Math.floor(s / bpl);
  const lastLine = Math.floor((e - 1) / bpl);
  for (let line = firstLine; line <= lastLine; line += 1) {
    const segStart = Math.max(s, line * bpl);
    const segEnd = Math.min(e, (line + 1) * bpl);
    if (segEnd <= segStart) {
      continue;
    }
    const lane = lanes?.[line];
    const bandH = lane === undefined
      ? GP_SEQ.strandH + GP_SEQ.rulerH + GP_SEQ.reverseH
      : lane.strandH + lane.rulerH + lane.reverseH;
    const x1 = metrics.xOf(segStart);
    const x2 = metrics.xOf(segEnd - 1) + metrics.charWidth;
    out.push({
      x: x1,
      y: metrics.yOf(segStart) + bandTop,
      w: Math.max(2, x2 - x1),
      h: bandH,
    });
  }
  return out;
}

/** 选区内拖拽热区左右各多出的宽度（1bp 选区也能稳稳按住） */
const BAND_PAD = 8;

/**
 * 选区内拖拽热区：只覆盖「双链碱基带」（不含刻度尺与引物泳道），
 * 手指按在选区上可以直接上下拉 → 边滚动边延长选区（可跨行框选到引物）；
 * 不盖住引物箭头，引物单击/长按照旧。
 */
function computeBandRects(
  range: Range | null,
  seqLength: number,
  metrics: SeqMetrics,
  lanes?: readonly SeqLaneMetrics[],
): GpFillRect[] {
  if (range === null || seqLength <= 0) {
    return [];
  }
  const s = Math.max(0, Math.min(range.start, seqLength - 1));
  const e = Math.max(s + 1, Math.min(range.end, seqLength));
  const bpl = metrics.basesPerLine;
  const out: GpFillRect[] = [];
  const firstLine = Math.floor(s / bpl);
  const lastLine = Math.floor((e - 1) / bpl);
  for (let line = firstLine; line <= lastLine; line += 1) {
    const segStart = Math.max(s, line * bpl);
    const segEnd = Math.min(e, (line + 1) * bpl);
    if (segEnd <= segStart) {
      continue;
    }
    const lane = lanes?.[line];
    const y = lane === undefined
      ? metrics.yOf(segStart) + GP_SEQ.rulerH
      : metrics.yOf(segStart) + lane.rulerH + lane.primerFwdH;
    const h = lane === undefined
      ? GP_SEQ.strandH + GP_SEQ.reverseH
      : lane.strandH + lane.reverseH;
    const x1 = metrics.xOf(segStart);
    const x2 = metrics.xOf(segEnd - 1) + metrics.charWidth;
    out.push({
      x: x1 - BAND_PAD,
      y,
      w: Math.max(2, x2 - x1 + BAND_PAD * 2),
      h,
    });
  }
  return out;
}

export const SeqVirtualList = forwardRef<SeqVirtualListHandle, SeqVirtualListProps>(
  function SeqVirtualList(props, ref): JSX.Element {
    const {
      sequence,
      seqLength,
      layout,
      rowHeight,
      mode,
      containerRef,
      onScrollTop,
      onSelect,
      colors,
    } = props;

    const [scrollTop, setScrollTop] = useState(0);
    const [viewportHeight, setViewportHeight] = useState(0);
    const [scrollLeft, setScrollLeft] = useState(0);
    const [viewportWidth, setViewportWidth] = useState(0);
    /** 单行模式：按下点在空白处，抬手仍是轻点则清高亮 */
    const blankTapRef = useRef<{ x: number; y: number } | null>(null);

    /** 变高行：每行顶部 y 前缀和 */
    const rowOffsets = useMemo(() => {
      const out = new Array<number>(props.lanes.length + 1);
      out[0] = 0;
      for (let index = 0; index < props.lanes.length; index += 1) {
        out[index + 1] = out[index] + Math.max(1, props.lanes[index].rowHeight);
      }
      return out;
    }, [props.lanes]);
    /** 单行模式 / 选区分界线用的基准行高（取最高一行） */
    const baseRowHeight = useMemo(
      () => props.lanes.reduce((max, lane) => Math.max(max, lane.rowHeight), Math.max(1, rowHeight)),
      [props.lanes, rowHeight],
    );
    const metrics = makeSeqMetrics(layout, seqLength, baseRowHeight, rowOffsets);
    const fallbackLane = useMemo(
      () =>
        gpLaneMetrics(12, {
          showEnzymes: true,
          showFeatures: true,
          showTranslation: true,
          showPrimers: true,
        }),
      [],
    );
    const lane0 = props.lanes[0] ?? fallbackLane;
    const hitSet = new Set(props.hits);

    // 视口尺寸（旋转 / 键盘弹出都会变）；测量对象 = 实际滚动容器，
    // clientWidth 不含滚动条，页面据此算 layout 避免右侧被裁。
    // 必须用 useLayoutEffect：首帧就要按真实宽度排版，否则会先按默认宽度画一帧再撑开。
    useLayoutEffect(() => {
      const el = containerRef.current;
      if (el === null || typeof ResizeObserver === 'undefined') {
        return undefined;
      }
      const observer = new ResizeObserver(() => {
        setViewportHeight(el.clientHeight);
        setViewportWidth(el.clientWidth);
        props.onViewportWidth?.(el.clientWidth);
      });
      observer.observe(el);
      setViewportHeight(el.clientHeight);
      setViewportWidth(el.clientWidth);
      props.onViewportWidth?.(el.clientWidth);
      return () => observer.disconnect();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [containerRef, mode]);

    const window_ = computeVariableVirtualWindow({
      scrollTop,
      viewportHeight: viewportHeight > 0 ? viewportHeight : baseRowHeight * 10,
      rowOffsets,
      overscan: 2,
    });

    // 单行模式专用换算器；lineHeight 必须保持 layout.lineHeight（字符行高），
    // 绝不设为块高（历史 bug：每个碱基继承 99px 行高）。
    const singleMetrics = makeSeqMetrics(
      { ...layout, basesPerLine: Math.max(1, seqLength), totalLines: 1 },
      seqLength,
      rowHeight,
    );

    const select = usePointerSelect({
      containerRef,
      metrics: mode === 'single' ? singleMetrics : metrics,
      seqLength,
      enabled: props.selectionEnabled,
      range: props.selection,
      onChange: onSelect,
      onDraggingChange: props.onDraggingChange,
      onLongPress: props.onLongPress,
      onLongPressCancel: props.onLongPressCancel,
      onSelectionAnchor: props.onSelectionAnchor,
      onCaret: props.onCaret,
      onBlankTap: props.onBlankTap,
    });

    const scrollToBase = useCallback(
      (base: number): void => {
        const el = containerRef.current;
        if (el === null) {
          return;
        }
        const clamped = Math.max(0, Math.min(seqLength - 1, base));
        if (mode === 'single') {
          const target = 8 + clamped * layout.charWidth;
          el.scrollLeft = Math.max(0, target - el.clientWidth / 2);
          return;
        }
        const row = Math.floor(clamped / layout.basesPerLine);
        const rowTop = rowOffsets[Math.min(row, rowOffsets.length - 2)] ?? 0;
        const rowH =
          (rowOffsets[Math.min(row + 1, rowOffsets.length - 1)] ?? rowTop) - rowTop;
        const target = rowTop - el.clientHeight / 2 + rowH / 2;
        el.scrollTop = Math.max(0, target);
        setScrollTop(el.scrollTop);
      },
      [containerRef, layout.basesPerLine, layout.charWidth, mode, rowOffsets, seqLength],
    );

    useImperativeHandle(ref, () => ({
      scrollToBase,
      getScrollTop: () => containerRef.current?.scrollTop ?? 0,
    }));

    if (mode === 'single') {
      const winStart = Math.max(0, Math.floor(scrollLeft / layout.charWidth) - SINGLE_OVERSCAN);
      const visibleChars = Math.ceil((viewportWidth > 0 ? viewportWidth : 360) / layout.charWidth) + 1;
      const winEnd = Math.min(seqLength, winStart + visibleChars + SINGLE_OVERSCAN * 2);
      const renderCount = Math.max(0, winEnd - winStart);

      const baseAtX = (clientX: number): number | null => {
        const el = containerRef.current;
        if (el === null) {
          return null;
        }
        const rect = el.getBoundingClientRect();
        // 单行模式原点 = gutterWidth（纯 padding 8px）
        const x = clientX - rect.left + el.scrollLeft - 8;
        const base = Math.floor(x / layout.charWidth);
        if (base < 0 || base >= seqLength) {
          return null;
        }
        return base;
      };

      const singleFill: GpFillRect[] =
        props.selection === null
          ? []
          : [
              {
                x: 8 + props.selection.start * layout.charWidth,
                y: 0,
                w: Math.max(2, (props.selection.end - props.selection.start) * layout.charWidth),
                h: GP_SEQ.strandH + GP_SEQ.rulerH + GP_SEQ.reverseH,
              },
            ];

      return (
        <Box
          ref={containerRef}
          className="gp-no-scrollbar"
          onScroll={(event) => {
            setScrollLeft(event.currentTarget.scrollLeft);
            onScrollTop(event.currentTarget.scrollTop);
          }}
          onPointerDown={(event) => {
            blankTapRef.current = null;
            if (!props.selectionEnabled) {
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            if (event.clientX - rect.left < 24 || rect.right - event.clientX < 24) {
              return;
            }
            const base = baseAtX(event.clientX);
            if (base === null) {
              blankTapRef.current = { x: event.clientX, y: event.clientY };
              return;
            }
            event.currentTarget.setPointerCapture?.(event.pointerId);
            props.onSelect({ start: base, end: base + 1 });
          }}
          onPointerMove={(event) => {
            const blankDown = blankTapRef.current;
            if (blankDown !== null) {
              const dx = event.clientX - blankDown.x;
              const dy = event.clientY - blankDown.y;
              if (dx * dx + dy * dy > 144) {
                blankTapRef.current = null;
              }
            }
            if (!props.selectionEnabled || event.buttons === 0) {
              return;
            }
            const current = props.selection;
            if (current === null) {
              return;
            }
            const anchor = current.end - current.start === 1 ? current.start : current.end - 1;
            const base = baseAtX(event.clientX);
            if (base === null) {
              return;
            }
            const lo = Math.min(anchor, base);
            const hi = Math.max(anchor, base);
            props.onSelect({ start: lo, end: hi + 1 });
          }}
          onPointerUp={(event) => {
            const blankDown = blankTapRef.current;
            blankTapRef.current = null;
            if (blankDown !== null) {
              const dx = event.clientX - blankDown.x;
              const dy = event.clientY - blankDown.y;
              if (dx * dx + dy * dy <= 144) {
                props.onBlankTap?.();
              }
            }
          }}
          onPointerCancel={() => {
            blankTapRef.current = null;
          }}
          sx={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowX: 'auto',
            overflowY: 'hidden',
            touchAction: 'pan-x',
            position: 'relative',
            bgcolor: 'transparent',
          }}
        >
          <Box
            sx={{
              position: 'relative',
              width: 8 + seqLength * layout.charWidth + 16,
              height: rowHeight,
            }}
          >
            <Box sx={{ position: 'relative', zIndex: 1 }}>
              <SeqLine
                startBase={winStart}
                sequence={sequence}
                seqLength={seqLength}
                metrics={{ ...singleMetrics, charWidth: layout.charWidth }}
                colorBases={props.colorBases}
                baseCase={props.baseCase}
                baseColors={props.baseColors}
                selection={props.selection}
                highlight={props.highlight}
                hits={hitSet}
                activeHit={props.activeHit}
                mismatches={props.mismatches}
                codonAa={props.codonAa}
                colors={colors}
                renderCount={renderCount}
                top={0}
                height={rowHeight}
                left={8 + winStart * layout.charWidth}
                palette={props.palette}
                dark={props.dark}
                featureLanes={props.featureLanes}
                lane={lane0}
                showTranslation={props.showTranslation}
                primers={props.primers}
                orfs={props.orfs}
                activeEnzyme={props.activeEnzyme}
                caretBase={props.caretBase}
                paint={props.paint}
                selectedFeatureId={props.selectedFeatureId}
                onFeatureTap={props.onFeatureTap}
                onFeatureLongPress={props.onFeatureLongPress}
                onPrimerTap={props.onPrimerTap}
                onPrimerLongPress={props.onPrimerLongPress}
                onCodonTap={props.onCodonTap}
                onEnzymeOpen={props.onEnzymeOpen}
                onEnzymeQuick={props.onEnzymeQuick}
              />
            </Box>
            {props.selection !== null && (
              <SelectionOverlay
                range={props.selection}
                metrics={singleMetrics}
                seqLength={seqLength}
                handleColor={colors.handle}
                posOf={(base) => ({ x: 8 + base * layout.charWidth, y: 0 })}
                onHandleDown={(handle, event) => select.startHandleDrag(handle, event)}
                handleHeight={Math.max(18, rowHeight - 2)}
                fillRects={singleFill}
                fillColor={props.selectionFill}
              />
            )}
          </Box>
        </Box>
      );
    }

    const lines: JSX.Element[] = [];
    for (let lineIndex = window_.renderFrom; lineIndex < window_.renderTo; lineIndex += 1) {
      const startBase = lineIndex * layout.basesPerLine;
      if (startBase >= seqLength) {
        break;
      }
      lines.push(
        <SeqLine
          key={lineIndex}
          startBase={startBase}
          sequence={sequence}
          seqLength={seqLength}
          metrics={metrics}
          colorBases={props.colorBases}
          baseCase={props.baseCase}
          baseColors={props.baseColors}
          selection={props.selection}
          highlight={props.highlight}
          hits={hitSet}
          activeHit={props.activeHit}
          mismatches={props.mismatches}
          codonAa={props.codonAa}
          colors={colors}
          renderCount={Math.min(layout.basesPerLine, seqLength - startBase)}
          top={rowOffsets[lineIndex] - rowOffsets[window_.renderFrom]}
          height={Math.max(1, rowOffsets[lineIndex + 1] - rowOffsets[lineIndex])}
          palette={props.palette}
          dark={props.dark}
          featureLanes={props.featureLanes}
          lane={props.lanes[lineIndex] ?? fallbackLane}
          showTranslation={props.showTranslation}
          primers={props.primers}
          features={props.features}
          orfs={props.orfs}
          activeEnzyme={props.activeEnzyme}
          caretBase={props.caretBase}
          paint={props.paint}
          methylated={props.methylated}
          enzymeSites={props.enzymeSites}
          selectedFeatureId={props.selectedFeatureId}
          onFeatureTap={props.onFeatureTap}
          onFeatureLongPress={props.onFeatureLongPress}
          onPrimerTap={props.onPrimerTap}
          onPrimerLongPress={props.onPrimerLongPress}
          onCodonTap={props.onCodonTap}
          onEnzymeOpen={props.onEnzymeOpen}
          onEnzymeQuick={props.onEnzymeQuick}
        />,
      );
    }

    const fillRects = computeFillRects(props.selection, seqLength, metrics, props.lanes);
    const bandRects = computeBandRects(props.selection, seqLength, metrics, props.lanes);

    return (
      <Box
        ref={containerRef}
        className="gp-no-scrollbar"
        onScroll={(event) => {
          setScrollTop(event.currentTarget.scrollTop);
          onScrollTop(event.currentTarget.scrollTop);
        }}
        onPointerDown={select.handlePointerDown}
        onPointerMove={select.handlePointerMove}
        onPointerUp={select.handlePointerUp}
        onPointerCancel={select.handlePointerCancel}
        sx={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          // 上下滑 = 滚动，左右滑 = 框选
          touchAction: 'pan-y',
          position: 'relative',
          overscrollBehavior: 'contain',
          bgcolor: 'transparent',
        }}
      >
        <Box
          sx={{
            position: 'relative',
            height: window_.totalHeight + 32,
            // 精确内容宽 + 水平居中：放大后内容左右留白对称，右侧不再被裁
            width: layout.contentWidth,
            margin: '0 auto',
          }}
        >
          <Box
            sx={{
              position: 'relative',
              transform: `translateY(${window_.offsetY}px)`,
              zIndex: 1,
            }}
          >
            {lines}
          </Box>
          {props.selection !== null && (
            <SelectionOverlay
              range={props.selection}
              metrics={metrics}
              seqLength={seqLength}
              handleColor={colors.handle}
              posOf={(base) => ({ x: metrics.xOf(base), y: metrics.yOf(base) })}
              onHandleDown={(handle, event) => select.startHandleDrag(handle, event)}
              onBandDown={(event) => {
                // 选区热区自带 touch-action:none：这里接管按下，避免容器再处理一次
                event.stopPropagation();
                select.handlePointerDown(event, true);
              }}
              handleHeight={Math.max(18, baseRowHeight - 14)}
              fillRects={fillRects}
              bandRects={bandRects}
              fillColor={props.selectionFill}
            />
          )}
        </Box>
      </Box>
    );
  },
);

export default SeqVirtualList;

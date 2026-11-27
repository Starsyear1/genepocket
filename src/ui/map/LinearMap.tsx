/**
 * 线形图谱（GenePad 1:1 复刻的线性分支）。
 *
 * 竖直分层（自上而下，整体在容器内垂直居中）：
 *   坐标尺（每 500 bp 主刻度，1k/2k 简写）
 *   → 酶切位点行（▼ + 酶名，间距不足只留 ▼）
 *   → 特征泳道（4 层，重叠自动换道，条宽至少容得下特征名）
 *   → 序列轴（等比铺满宽度，左右各 16px 内边距）
 *   → 引物行
 *
 * 特征条颜色改为 GenePad 渲染层映射 `gpFeatureColor()`（不写回 feature.color）。
 * 交互：单指拖动 = 横向平移，双指捏合 = 0.5×–4×，双击复位，点击命中 = 碱基 → 特征。
 * 右下 −/+/↺ 缩放按钮、底部操作提示、右下角文件名均已移除。
 */
import Box from '@mui/material/Box';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';

import {
  layoutLinearFeatures,
  truncateToWidth,
  type LinearFeatureInput,
} from '../../core/geometry';
import { groupThousands } from '../../core/format';
import { t } from '../../i18n';
import { gpFeatureColor, gpPalette, type GpPalette } from '../../ui/genepad/gp';
import type { MapLayers } from '../../store/uiStore';
import type { Range, SequenceDoc } from '../../types';
import type { MapEnzymeSite } from './enzymeDisplay';
import { useFeatureLabelLongPress } from './MapLabels';
import { groupEnzymeMarkers } from '../seq/enzymeMarkers';

export interface MethylMarkInput {
  /** 0-based 起点 */
  start: number;
  /** Dam / Dcm / EcoKI / EcoBI / CpG */
  enzyme: string;
}

export interface LinearMapProps {
  doc: SequenceDoc;
  layers: MapLayers;
  enzymeSites: readonly MapEnzymeSite[];
  selectedId: string | null;
  coverage: Range | null;
  mode: 'light' | 'dark';
  onSelect: (id: string | null) => void;
  /** 长按 DNA 轴线后拖选的范围（end 不含），松手时上报 */
  onRangeSelect?: (range: Range) => void;
  /** 长按标注标签 / 色条：打开该标注的编辑弹层 */
  onFeatureLongPress?: (featureId: string) => void;
  onOverflow: (ids: string[]) => void;
  /** 由 MapPage 用 gpPalette(resolvedMode) 传入；不传时按 mode 回落 */
  palette?: GpPalette;
  /** 「≡」按钮：酶切刻度显隐 */
  showEnzymeTicks?: boolean;
  /** ↺ 复位：数值变化即复位视图 */
  resetSignal?: number;
  /** ←/→ 平移：数值变化即按 dir 平移一段（长按连续由 MapPage 触发） */
  panCommand?: { dir: 1 | -1; seq: number };
  /** 供下载按钮导出 SVG */
  svgRef?: Ref<SVGSVGElement>;
  /** 顶部预留高度（chips 行实测值，MapPage 传入；横屏高度约束用） */
  reservedTopPx?: number;
  /** 底部预留高度（控制面板实测值，MapPage 传入；横屏高度约束用） */
  reservedBottomPx?: number;
  /** 甲基化位点（只在**线性**视图画出；传空数组 / 不传 = 不显示） */
  methylSites?: readonly MethylMarkInput[];
  /**
   * 导出模式：视图强制回到默认（重置缩放）状态，并隐藏光标 / 框选等交互痕迹。
   * 导出瞬间由 MapPage 打开，取完 SVG 立即关闭。
   */
  exportMode?: boolean;
}

/** 甲基化系统 → 轨道颜色（dam 蓝 / dcm 绿 / I 型橙 / CpG 粉） */
function methylColor(enzyme: string, pal: GpPalette): string {
  switch (enzyme) {
    case 'Dam':
      return pal.blue;
    case 'Dcm':
      return pal.greenBar;
    case 'EcoKI':
    case 'EcoBI':
      return pal.orangeBar;
    default:
      return pal.pinkBar;
  }
}

/** 最小缩放 = 1：整条序列刚好铺满可视宽度，不能再缩小看到序列以外的空白 */
const MIN_ZOOM = 1;
/** 线性视图最大缩放：以单碱基约占 10px 宽为准，序列越长可放得越大 */
const BASE_PX_MAX = 10;
const PADDING = 16;
const LANES = 4;
const LANE_HEIGHT = 30;
const DOUBLE_TAP_MS = 320;
/** 视图内最多显示的酶名数量（与序列页 / 环形图谱一致：滚到哪显示哪） */
const MAX_ENZYME_NAMES = 8;

/** 刻度候选步长（bp）：放大到单碱基级时逐级落到 1bp */
const TICK_STEPS: readonly number[] = Object.freeze([
  1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000, 100000,
]);

interface Viewport {
  panX: number;
  zoom: number;
}

/** 导出固定视图：重置缩放后的默认状态 */
const DEFAULT_VIEWPORT: Viewport = { panX: 0, zoom: 1 };

interface FeatureItem extends LinearFeatureInput {
  name: string;
  color: string;
  strand: number;
}

/** 刻度标签：间隔 ≥ 1000 时用 k 简写（4732 → '4.7k'），放大后间隔变小则显示完整数字（3620 → '3,620'） */
function formatTick(base: number, step: number): string {
  if (step < 1000) {
    return base.toLocaleString('en-US');
  }
  if (base < 1000) {
    return String(base);
  }
  const k = base / 1000;
  return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureText(text: string, fontSize = 10): number {
  if (typeof document === 'undefined') {
    return text.length * fontSize * 0.62;
  }
  if (measureCtx === null) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  if (measureCtx === null) {
    return text.length * fontSize * 0.62;
  }
  measureCtx.font = `${fontSize}px system-ui, -apple-system, sans-serif`;
  return measureCtx.measureText(text).width;
}

/** 线形图谱 */
export function LinearMap(props: LinearMapProps): JSX.Element {
  const pal = props.palette ?? gpPalette(props.mode);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 320 });
  const [viewportState, setViewport] = useState<Viewport>({ panX: 0, zoom: 1 });
  /** 纵向滚动（矮视口时内容放不下，如横屏）；不显示滑块，直接上下拖动 */
  const [panYState, setPanY] = useState(0);
  /** 导出：固定为「重置缩放」后的默认视图，与当前平移 / 缩放无关 */
  const exporting = props.exportMode === true;
  const viewport = exporting ? DEFAULT_VIEWPORT : viewportState;
  const panY = exporting ? 0 : panYState;
  const clipId = `gp-linear-clip-${useId().replace(/:/g, '')}`;
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startPan: number;
    startPanY: number;
  } | null>(null);
  /** 底部横滑条拖动状态 */
  const scrollDragRef = useRef<{ startX: number; startPan: number } | null>(null);
  const pinchRef = useRef<{ distance: number; startZoom: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const tapRef = useRef<{ at: number; x: number } | null>(null);
  const movedRef = useRef(0);
  /** 点 DNA 轴线后的位置光标（0-based） */
  const [cursorBase, setCursorBase] = useState<number | null>(null);
  /** 长按拖选中的范围；松手后若跳转序列则清空 */
  const [rangeSel, setRangeSel] = useState<Range | null>(null);
  const rangeSelRef = useRef<Range | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number; base: number } | null>(null);
  const selectingRef = useRef(false);
  const rangeMovedRef = useRef(false);

  const clearLongPress = useCallback((): void => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  useEffect(() => clearLongPress, [clearLongPress]);

  const featureLabelPress = useFeatureLabelLongPress(props.onFeatureLongPress);

  // 容器尺寸：首帧绘制前量出真实宽高，避免先按 320×320 画一帧再撑开。
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (el === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const apply = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    apply();
    return () => observer.disconnect();
  }, []);

  // ↺ 复位视图：由底部控制面板触发
  const resetSignal = props.resetSignal ?? 0;
  useEffect(() => {
    if (resetSignal > 0) {
      setViewport({ panX: 0, zoom: 1 });
      setPanY(0);
    }
  }, [resetSignal]);

  // ←/→ 平移：线性模式下底部控制面板的箭头按钮（长按连续由页面侧定时器连发）
  const panSeq = props.panCommand?.seq ?? 0;
  const panDirRef = useRef<1 | -1>(1);
  panDirRef.current = props.panCommand?.dir ?? 1;
  useEffect(() => {
    if (panSeq <= 0) {
      return;
    }
    setViewport((prev) => {
      const maxPan = Math.max(0, innerW * prev.zoom - innerW);
      const next = prev.panX + panDirRef.current * innerW * 0.7;
      return { ...prev, panX: Math.min(maxPan, Math.max(0, next)) };
    });
    // 只随命令序号触发；innerW 变化不应单独平移
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panSeq]);

  const seqLength = Math.max(1, props.doc.seqLength);
  const innerW = Math.max(40, size.w - PADDING * 2);
  // 最大缩放由序列长度决定：放到单碱基约 10px 为止；
  // 短片段不必放大太多，长质粒可以一路放到看清单个碱基。
  const maxZoom = Math.max(4, (BASE_PX_MAX * seqLength) / innerW);
  const scale = (innerW * viewport.zoom) / seqLength;

  // 序列变短（换了文件）时把超限的缩放收回到新上限
  useEffect(() => {
    setViewport((prev) => (prev.zoom <= maxZoom ? prev : { panX: 0, zoom: maxZoom }));
  }, [maxZoom]);

  const clampPan = useCallback(
    (panX: number): number => {
      const maxPan = Math.max(0, innerW * viewport.zoom - innerW);
      return Math.min(maxPan, Math.max(0, panX));
    },
    [innerW, viewport.zoom],
  );

  const xOf = useCallback(
    (base: number): number => PADDING + base * scale - viewport.panX,
    [scale, viewport.panX],
  );

  // 底部横滑条：thumb 宽度 = 可见区间占比，位置 = 当前平移进度；zoom = 1 时整条可见，隐藏
  const scrollRange = Math.max(0, innerW * viewport.zoom - innerW);
  const thumbW = scrollRange > 0 ? Math.min(innerW, Math.max(28, innerW / viewport.zoom)) : innerW;
  const thumbX = scrollRange > 0 ? (viewport.panX / scrollRange) * (innerW - thumbW) : 0;

  const onScrollPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const travel = Math.max(1, innerW - thumbW);
    // 点轨道（滑块以外）时先把滑块中心移过去，随后继续拖动
    const startPan =
      localX < thumbX || localX > thumbX + thumbW
        ? clampPan(((localX - thumbW / 2) / travel) * scrollRange)
        : viewport.panX;
    if (startPan !== viewport.panX) {
      setViewport((prev) => ({ ...prev, panX: startPan }));
    }
    scrollDragRef.current = { startX: event.clientX, startPan };
  };

  const onScrollPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = scrollDragRef.current;
    if (drag === null) {
      return;
    }
    event.stopPropagation();
    const travel = Math.max(1, innerW - thumbW);
    const next = drag.startPan + ((event.clientX - drag.startX) / travel) * scrollRange;
    setViewport((prev) => ({ ...prev, panX: clampPan(next) }));
  };

  const onScrollPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.stopPropagation();
    scrollDragRef.current = null;
  };

  // 竖直分层：整块约 300px 高。矮宽视口（横屏）时收进 chips 行与控制面板
  // 之间的预留带（实测值由 MapPage 传入）；竖屏高度充裕，保持原居中布局。
  // 有甲基化位点时在最上面插一条 22px 的轨道（环形视图不显示，不影响原有布局）。
  const methylSites = props.methylSites ?? [];
  const methylLaneH = methylSites.length > 0 ? 22 : 0;
  const contentH = 300 + methylLaneH;
  const reserveTop = props.reservedTopPx ?? 0;
  const reserveBottom = props.reservedBottomPx ?? 0;
  const bandH = Math.max(120, size.h - reserveTop - reserveBottom);
  // 矮视口（横屏）放不下整块内容时改为纵向滚动，右侧显示竖直滑块
  const viewH = Math.max(0, size.h - reserveTop - reserveBottom);
  const maxPanY = Math.max(0, contentH + 16 - viewH);
  const panYClamped = Math.min(maxPanY, Math.max(0, panY));
  const heightGoverned = bandH < size.w;
  const top =
    maxPanY > 0
      ? reserveTop + 8
      : heightGoverned
        ? reserveTop + Math.max(16, (bandH - contentH) / 2)
        : Math.max(16, (size.h - contentH) / 2);
  // 竖滑块几何：轨道高度 = 可视区高度，滑块高度按内容/可视比例
  const vTrackH = Math.max(1, viewH - 16);
  const vThumbH = Math.max(20, vTrackH * Math.min(1, viewH / (contentH + 16)));
  const vThumbTop = maxPanY > 0 ? (panYClamped / maxPanY) * (vTrackH - vThumbH) : 0;
  const rulerY = top + 16;
  const methylY = top + 42;
  const enzymeY = top + 54 + methylLaneH;
  const featureTop = top + 96 + methylLaneH;
  const axisY = featureTop + LANES * LANE_HEIGHT + 24;

  const features = useMemo<FeatureItem[]>(
    () =>
      props.doc.features
        .filter((feature) => feature.hidden !== true && feature.hideOnMap !== true)
        .slice(0, 200)
        .map((feature) => ({
        id: feature.id,
        name: feature.name,
        start: feature.start,
        end: feature.end,
        // 优先使用标注自身颜色；无自定义色时回退到类型配色
        color: feature.color || gpFeatureColor(feature.type, feature.strand),
        strand: feature.strand,
      })),
    [props.doc.features],
  );

  const barLayout = useMemo(
    () =>
      layoutLinearFeatures(features, {
        xOf,
        width: size.w,
        padding: PADDING,
        maxLanes: LANES,
        gap: 4,
        // 条宽至少容得下特征名（名字优先于精确比例，避免「看不见是什么」）
        minWidth: (item) => measureText(item.name) + 10,
      }),
    [features, xOf, size.w],
  );

  const ticks = useMemo(() => {
    const step = TICK_STEPS.find((candidate) => candidate * scale >= 48) ?? 100_000;
    const minor = Math.max(1, Math.round(step / 5));
    const out: Array<{ base: number; label: string | null; major: boolean }> = [];
    const first = Math.ceil(viewport.panX / scale / minor) * minor;
    const lastBase = Math.min(seqLength, (viewport.panX + innerW) / scale);
    for (let base = first; base <= lastBase; base += minor) {
      const isMajor = base % step === 0;
      const x = xOf(base);
      if (x < PADDING - 1 || x > size.w - PADDING + 1) {
        continue;
      }
      out.push({ base, label: isMajor ? formatTick(base, step) : null, major: isMajor });
    }
    return out;
  }, [scale, viewport.panX, innerW, seqLength, xOf, size.w]);

  const enzymeMarkers = useMemo(
    () =>
      props.layers.enzymes && (props.showEnzymeTicks ?? true)
        ? groupEnzymeMarkers(props.enzymeSites, {
            xOf,
            mergePx: 10,
            minLabelGapPx: 56,
            measure: (text) => measureText(text, 9),
          }).filter((marker) => marker.x >= PADDING - 2 && marker.x <= size.w - PADDING + 2)
        : [],
    [props.enzymeSites, props.layers.enzymes, props.showEnzymeTicks, xOf, size.w],
  );

  /**
   * 视图内最多 8 个酶名：按「名称首次出现的 x」排序取前 8，
   * 其余位点只画 ▼ 不写名字（平移/缩放后自动换一批）。
   */
  const visibleEnzymeNames = useMemo(() => {
    const firstX = new Map<string, number>();
    for (const marker of enzymeMarkers) {
      for (const name of marker.names) {
        const prev = firstX.get(name);
        if (prev === undefined || marker.x < prev) {
          firstX.set(name, marker.x);
        }
      }
    }
    return new Set(
      [...firstX.entries()]
        .sort((a, b) => a[1] - b[1])
        .slice(0, MAX_ENZYME_NAMES)
        .map(([name]) => name),
    );
  }, [enzymeMarkers]);

  /** 酶名 → 精确切点总数（≥2 时标签用红色，GenePad 惯例） */
  const cutCountByName = useMemo(() => {
    const map = new Map<string, number>();
    for (const site of props.enzymeSites) {
      map.set(site.name, Math.max(map.get(site.name) ?? 1, site.count ?? 1));
    }
    return map;
  }, [props.enzymeSites]);

  /**
   * 酶切位点行上方的小酶名标签（8px，深灰/红）：
   * 按 x 位置贪心避让，放不下省略文字；只给未合并的单元标记起名。
   */
  const enzymeTopLabels = useMemo(() => {
    const out: Array<{ x: number; text: string; color: string }> = [];
    let lastLabelEnd = Number.NEGATIVE_INFINITY;
    for (const marker of enzymeMarkers) {
      if (marker.count !== 1) {
        continue;
      }
      const name = marker.names[0];
      // 视图内最多 8 个酶名：超出名额的位点只保留 ▼
      if (!visibleEnzymeNames.has(name)) {
        continue;
      }
      const width = measureText(name, 8);
      if (marker.x - width / 2 < PADDING) {
        continue;
      }
      if (marker.x - width / 2 < lastLabelEnd + 4) {
        continue;
      }
      out.push({
        x: marker.x,
        text: name,
        color: (cutCountByName.get(name) ?? 1) >= 2 ? pal.red : pal.sub,
      });
      lastLabelEnd = marker.x + width / 2;
    }
    return out;
  }, [enzymeMarkers, visibleEnzymeNames, cutCountByName, pal.red, pal.sub]);

  /**
   * 甲基化位点行：dam 蓝 / dcm 绿 / I 型橙 / CpG 粉。
   * 位点可能很密（CpG），只在避让得开时显示系统名；其余只画小方点。
   */
  const methylMarks = useMemo(() => {
    const out: Array<{ x: number; enzyme: string; color: string; showLabel: boolean }> = [];
    let lastLabelEnd = Number.NEGATIVE_INFINITY;
    let labels = 0;
    for (const site of methylSites) {
      const x = xOf(site.start);
      if (x < PADDING - 1 || x > size.w - PADDING + 1) {
        continue;
      }
      const width = measureText(site.enzyme, 8);
      const showLabel = labels < 12 && x - width / 2 > lastLabelEnd + 4;
      if (showLabel) {
        lastLabelEnd = x + width / 2;
        labels += 1;
      }
      out.push({ x, enzyme: site.enzyme, color: methylColor(site.enzyme, pal), showLabel });
    }
    return out;
  }, [methylSites, xOf, size.w, pal]);

  const primers = useMemo(
    () =>
      props.layers.primers
        ? props.doc.primers
            .filter((primer) => primer.hideOnMap !== true)
            .slice(0, 60)
            .map((primer) => ({
            id: primer.id,
            name: primer.name,
            x1: xOf(primer.bindStart),
            x2: xOf(primer.bindEnd),
            strand: primer.strand === -1 ? (-1 as const) : (1 as const),
            color: primer.color || pal.greenBar,
          }))
        : [],
    [props.doc.primers, props.layers.primers, xOf, pal.greenBar],
  );

  const baseAt = (clientX: number): number | null => {
    const el = containerRef.current;
    if (el === null) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const base = (clientX - rect.left - PADDING + viewport.panX) / scale;
    if (base < 0 || base > seqLength) {
      return null;
    }
    return Math.min(seqLength - 1, Math.max(0, Math.floor(base)));
  };

  /** 以某碱基为中心放大一档（到上限后只居中）：点中特征 / 引物后聚焦 */
  const zoomToBase = (base: number): void => {
    const zoom = Math.min(maxZoom, viewport.zoom * 2);
    const nextScale = (innerW * zoom) / seqLength;
    const maxPan = Math.max(0, innerW * zoom - innerW);
    const panX = Math.min(maxPan, Math.max(0, base * nextScale - innerW / 2));
    setViewport({ panX, zoom });
  };

  /** 点击命中：优先按视觉条判断（短标签被最小宽度撑宽后也能点中），未命中再按碱基 */
  const hitBar = (px: number, py: number): { id: string; base: number } | null => {
    const scale = (innerW * viewport.zoom) / seqLength;
    // 内容整体上移了 panY，换算回内容坐标
    const pyc = py + panYClamped;
    for (const bar of barLayout.bars) {
      const w = Math.max(6, bar.x2 - bar.x1);
      const y = featureTop + bar.lane * LANE_HEIGHT + 2;
      if (px >= bar.x1 - 2 && px <= bar.x1 + w + 2 && pyc >= y - 10 && pyc <= y + 21) {
        // 以条的视觉中心作聚焦点：短标签被最小宽度撑宽后，条中心才会落在视口中心
        return { id: bar.item.id, base: (bar.x1 + w / 2 - PADDING + viewport.panX) / scale };
      }
    }
    for (const primer of primers) {
      const x1 = Math.min(primer.x1, primer.x2);
      const x2 = Math.max(primer.x1, primer.x2);
      if (px < x1 - 2 || px > x2 + 2) {
        continue;
      }
      const inRow =
        primer.strand === 1
          ? pyc >= axisY - 24 && pyc <= axisY - 2
          : pyc >= axisY + 4 && pyc <= axisY + 28;
      if (inRow) {
        return { id: primer.id, base: ((x1 + x2) / 2 - PADDING + viewport.panX) / scale };
      }
    }
    return null;
  };

  /** 点击是否落在 DNA 轴线（标签下方那条线）上 */
  const lineBaseAt = (clientX: number, clientY: number): number | null => {
    const el = containerRef.current;
    if (el === null) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const pyc = clientY - rect.top + panYClamped;
    if (Math.abs(pyc - axisY) > 7) {
      return null;
    }
    return baseAt(clientX);
  };

  const selectAt = (clientX: number, clientY: number): void => {
    // DNA 轴线：优先显示位置光标，不再按“这一列有标注”去抢选择
    const lineBase = lineBaseAt(clientX, clientY);
    if (lineBase !== null) {
      setCursorBase(lineBase);
      setRangeSel(null);
      rangeSelRef.current = null;
      return;
    }
    const el = containerRef.current;
    if (el !== null) {
      const rect = el.getBoundingClientRect();
      const hit = hitBar(clientX - rect.left, clientY - rect.top);
      if (hit !== null) {
        setCursorBase(null);
        props.onSelect(hit.id);
        zoomToBase(hit.base);
        return;
      }
    }
    // 空白区域：取消选择（标注自己的标签仍有点击事件，会在 click 阶段重新选中）
    props.onSelect(null);
    setCursorBase(null);
    setRangeSel(null);
    rangeSelRef.current = null;
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    movedRef.current = 0;
    if (pointers.current.size === 1) {
      featureLabelPress.begin(event);
      dragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startPan: viewport.panX,
        startPanY: panY,
      };
      // 长按 DNA 轴线 → 框选；其它位置仍是平移/点击
      clearLongPress();
      const base = lineBaseAt(event.clientX, event.clientY);
      if (base !== null) {
        longPressStartRef.current = { x: event.clientX, y: event.clientY, base };
        longPressTimerRef.current = window.setTimeout(() => {
          const start = longPressStartRef.current;
          if (start === null) {
            return;
          }
          selectingRef.current = true;
          dragRef.current = null;
          rangeMovedRef.current = false;
          const initial: Range = { start: start.base, end: start.base + 1 };
          rangeSelRef.current = initial;
          setRangeSel(initial);
          setCursorBase(start.base);
          longPressTimerRef.current = null;
        }, 480);
      }
    } else if (pointers.current.size === 2) {
      featureLabelPress.cancel();
      clearLongPress();
      if (selectingRef.current) {
        selectingRef.current = false;
        setRangeSel(null);
        rangeSelRef.current = null;
      }
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), startZoom: viewport.zoom };
      dragRef.current = null;
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.has(event.pointerId)) {
      return;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (featureLabelPress.move(event)) {
      dragRef.current = null;
      return;
    }

    // 长按已触发：拖动只调整框选范围，不再平移图谱
    if (selectingRef.current) {
      const start = longPressStartRef.current?.base;
      const base = baseAt(event.clientX);
      if (base !== null && start !== undefined) {
        const lo = Math.min(start, base);
        const hi = Math.max(start, base) + 1;
        if (lo !== rangeSelRef.current?.start || hi !== rangeSelRef.current?.end) {
          rangeMovedRef.current = true;
        }
        const next: Range = { start: lo, end: hi };
        rangeSelRef.current = next;
        setRangeSel(next);
        setCursorBase(base);
      }
      return;
    }

    // 长按计时中：移动超过阈值就当作平移/点击手势，取消长按
    if (longPressTimerRef.current !== null) {
      const start = longPressStartRef.current;
      if (
        start !== null &&
        Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) >= 8
      ) {
        clearLongPress();
      }
    }

    if (pointers.current.size === 2 && pinchRef.current !== null) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const ratio = distance / Math.max(1, pinchRef.current.distance);
      // 捏合不是点击：标记已移动，避免抬手时被误判为点选标签
      movedRef.current = 999;
      const zoom = Math.min(maxZoom, Math.max(MIN_ZOOM, pinchRef.current.startZoom * ratio));
      setViewport((prev) => {
        // 以视口中心为锚点缩放：中心碱基保持不动，选中的标签不会跑出视图
        const centerBase = (innerW / 2 + prev.panX) / ((innerW * prev.zoom) / seqLength);
        const nextScale = (innerW * zoom) / seqLength;
        const maxPan = Math.max(0, innerW * zoom - innerW);
        const panX = Math.min(maxPan, Math.max(0, centerBase * nextScale - innerW / 2));
        return { panX, zoom };
      });
      return;
    }
    const drag = dragRef.current;
    if (drag === null) {
      return;
    }
    const delta = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    movedRef.current = Math.max(movedRef.current, Math.abs(delta), Math.abs(deltaY));
    // 矮视口（横屏）内容放不下时允许上下拖动查看
    if (maxPanY > 0) {
      setPanY(Math.min(maxPanY, Math.max(0, drag.startPanY - deltaY)));
    }
    setViewport((prev) => ({ ...prev, panX: clampPan(drag.startPan - delta) }));
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    const featureLongPressed = featureLabelPress.end();
    pointers.current.delete(event.pointerId);
    clearLongPress();
    if (pointers.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointers.current.size === 0) {
      // 长按框选结束：有拖动 → 保留蓝色范围并上报；没拖动 → 只留位置光标。
      // 线性框选后仍停留在图谱，范围不能随松手清掉。
      if (selectingRef.current) {
        selectingRef.current = false;
        const range = rangeSelRef.current;
        const moved = rangeMovedRef.current;
        rangeMovedRef.current = false;
        if (range !== null && moved && range.end > range.start) {
          props.onRangeSelect?.(range);
        } else if (range !== null) {
          setCursorBase(range.start);
          setRangeSel(null);
          rangeSelRef.current = null;
        }
        dragRef.current = null;
        return;
      }
      dragRef.current = null;
      if (featureLongPressed) {
        tapRef.current = null;
        return;
      }
      if (movedRef.current < 8) {
        const now = Date.now();
        const last = tapRef.current;
        if (last !== null && now - last.at < DOUBLE_TAP_MS && Math.abs(last.x - event.clientX) < 24) {
          setViewport({ panX: 0, zoom: 1 });
          setPanY(0);
          tapRef.current = null;
          return;
        }
        tapRef.current = { at: now, x: event.clientX };
        selectAt(event.clientX, event.clientY);
      }
    }
  };

  const onPointerCancel = (): void => {
    featureLabelPress.cancel();
    clearLongPress();
    pointers.current.clear();
    pinchRef.current = null;
    dragRef.current = null;
    if (selectingRef.current) {
      selectingRef.current = false;
      setRangeSel(null);
      rangeSelRef.current = null;
    }
  };

  const hasRange = rangeSel !== null && rangeSel.end > rangeSel.start;
  const cursorX = cursorBase === null ? 0 : xOf(cursorBase + 0.5);
  const cursorLabelX =
    cursorBase === null
      ? 0
      : Math.min(size.w - PADDING - 26, Math.max(PADDING + 26, cursorX));

  return (
    <Box
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      sx={{
        position: 'relative',
        flex: '1 1 auto',
        minHeight: 0,
        overflow: 'hidden',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        bgcolor: pal.canvas,
      }}
    >
      <svg ref={props.svgRef} width={size.w} height={size.h} role="img" aria-label={t('map.linear')}>
        {/* 纵向滚动：内容超出可视区时整体上移，裁剪在预留带内 */}
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={reserveTop} width={size.w} height={viewH} />
          </clipPath>
        </defs>
        <g data-map-content="1">
        <g clipPath={`url(#${clipId})`}>
        <g transform={`translate(0 ${-panYClamped})`}>
        {/* 坐标尺（结构信息，不随「标签」图层关闭） */}
        {ticks.map((tick) => (
          <g key={`tick-${tick.base}`}>
            <line
              x1={xOf(tick.base)}
              y1={rulerY}
              x2={xOf(tick.base)}
              y2={rulerY + (tick.major ? 6 : 3)}
              stroke={pal.sub}
              strokeWidth={1}
              opacity={tick.major ? 0.8 : 0.4}
            />
            {tick.label !== null && (
              <text
                x={xOf(tick.base)}
                y={rulerY - 4}
                fontSize={10}
                fill={pal.sub}
                textAnchor="middle"
              >
                {tick.label}
              </text>
            )}
          </g>
        ))}

        {/* 甲基化位点行：紧贴标尺下方，只在线性视图出现 */}
        {methylMarks.map((mark, index) => (
          <g key={`methyl-${index}`} pointerEvents="none">
            <rect
              x={mark.x - 1.5}
              y={methylY - 2}
              width={3}
              height={8}
              rx={1}
              fill={mark.color}
            />
            {mark.showLabel && (
              <text x={mark.x} y={methylY - 6} fontSize={8} fill={mark.color} textAnchor="middle">
                {mark.enzyme}
              </text>
            )}
          </g>
        ))}

        {/* 酶切位点行（无短刻线：▼ 指针 + 酶名，与 GenePad 一致） */}
        {enzymeMarkers.map((marker) => (
          <g key={`enz-${marker.base}-${marker.x}`}>
            <text x={marker.x} y={enzymeY + 8} fontSize={8} fill={pal.tick} textAnchor="middle">
              ▼
            </text>
            {marker.showLabel &&
              marker.names.every((name) => visibleEnzymeNames.has(name)) && (
              <text x={marker.x} y={enzymeY + 25} fontSize={9} fill={pal.tick} textAnchor="middle">
                {marker.label}
              </text>
            )}
          </g>
        ))}

        {/* 酶切位点行上方的小酶名标签（贪心避让，放不下省略） */}
        {enzymeTopLabels.map((label, index) => (
          <text
            key={`enztop-${index}`}
            x={label.x}
            y={enzymeY - 6}
            fontSize={8}
            fill={label.color}
            textAnchor="middle"
            pointerEvents="none"
          >
            {label.text}
          </text>
        ))}

        {/* 特征泳道 */}
        {props.layers.features &&
          barLayout.bars.map((bar) => {
            const width = Math.max(6, bar.x2 - bar.x1);
            const label = truncateToWidth(bar.item.name, width - 8, (value) => measureText(value));
            const active = bar.item.id === props.selectedId;
            const y = featureTop + bar.lane * LANE_HEIGHT + 2;
            return (
              <g
                key={bar.item.id}
                data-gp-feature={bar.item.id}
                onClick={(event) => {
                  if (!featureLabelPress.click(event, bar.item.id)) {
                    props.onSelect(bar.item.id);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={bar.x1}
                  y={y}
                  width={width}
                  height={16}
                  rx={4}
                  fill={bar.item.color}
                  opacity={props.selectedId !== null && !active ? 0.55 : 0.95}
                  stroke={active ? pal.text : 'none'}
                  strokeWidth={active ? 1.5 : 0}
                />
                <text x={bar.x1 + 4} y={y + 11} fontSize={9} fill="#FFFFFF" pointerEvents="none">
                  {label.text}
                </text>
                {bar.item.strand !== 0 && width > 44 && (
                  <text
                    x={bar.item.strand === 1 ? bar.x1 + width - 10 : bar.x1 + width - 12}
                    y={y + 11}
                    fontSize={8}
                    fill="#FFFFFF"
                    pointerEvents="none"
                  >
                    {bar.item.strand === 1 ? '▶' : '◀'}
                  </text>
                )}
              </g>
            );
          })}

        {/* 超出 4 层泳道的特征：轴下方细线 */}
        {barLayout.dropped > 0 && (
          <line
            x1={PADDING}
            y1={axisY + 6}
            x2={size.w - PADDING}
            y2={axisY + 6}
            stroke={pal.sub}
            strokeWidth={1}
            strokeDasharray="2 4"
            opacity={0.5}
          />
        )}

        {/* 比对覆盖区间 */}
        {props.coverage !== null && (
          <rect
            x={Math.max(PADDING, xOf(props.coverage.start))}
            y={featureTop - 6}
            width={Math.max(
              2,
              Math.min(size.w - PADDING, xOf(props.coverage.end)) -
                Math.max(PADDING, xOf(props.coverage.start)),
            )}
            height={axisY - featureTop + 12}
            fill={pal.selection}
            opacity={0.18}
            rx={3}
          />
        )}

        {/* 长按拖选的范围（导出时不带交互痕迹） */}
        {!exporting && hasRange && rangeSel !== null && (
          <g pointerEvents="none">
            <rect
              x={Math.max(PADDING, xOf(rangeSel.start))}
              y={featureTop - 6}
              width={Math.max(
                2,
                Math.min(size.w - PADDING, xOf(rangeSel.end)) -
                  Math.max(PADDING, xOf(rangeSel.start)),
              )}
              height={axisY - featureTop + 12}
              fill={pal.blue}
              opacity={0.16}
              rx={3}
            />
            <line
              x1={Math.max(PADDING, xOf(rangeSel.start))}
              y1={featureTop - 6}
              x2={Math.max(PADDING, xOf(rangeSel.start))}
              y2={axisY + 6}
              stroke={pal.blue}
              strokeWidth={1.2}
            />
            <line
              x1={Math.min(size.w - PADDING, xOf(rangeSel.end))}
              y1={featureTop - 6}
              x2={Math.min(size.w - PADDING, xOf(rangeSel.end))}
              y2={axisY + 6}
              stroke={pal.blue}
              strokeWidth={1.2}
            />
          </g>
        )}

        {/* 序列轴 */}
        <line
          x1={PADDING}
          y1={axisY}
          x2={size.w - PADDING}
          y2={axisY}
          stroke={pal.sub}
          strokeWidth={1.5}
          opacity={0.75}
        />
        <line x1={PADDING} y1={axisY - 4} x2={PADDING} y2={axisY + 4} stroke={pal.sub} strokeWidth={1.5} />
        <line
          x1={size.w - PADDING}
          y1={axisY - 4}
          x2={size.w - PADDING}
          y2={axisY + 4}
          stroke={pal.sub}
          strokeWidth={1.5}
        />

        {/* 点 DNA 轴线后的位置光标：竖线 + 顶部碱基编号（导出时不带） */}
        {!exporting && cursorBase !== null && (
          <g pointerEvents="none">
            <line
              x1={cursorX}
              y1={featureTop - 8}
              x2={cursorX}
              y2={axisY + 12}
              stroke={pal.blue}
              strokeWidth={1.4}
              strokeLinecap="round"
            />
            <circle cx={cursorX} cy={axisY} r={2.6} fill={pal.canvas} stroke={pal.blue} strokeWidth={1.4} />
            <g transform={`translate(${cursorLabelX} ${featureTop - 10})`}>
              <rect x={-26} y={-13} width={52} height={17} rx={5} fill={pal.canvas} stroke={pal.blue} strokeWidth={1} />
              <text x={0} y={-1} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={pal.blue}>
                {groupThousands(cursorBase + 1)}
              </text>
            </g>
          </g>
        )}

        {/* 引物：正向画在轴上方（箭头朝右）、反向画在轴下方（箭头朝左）；
            直角梯形 + 斜边延伸小截线表示 5′→3′ 方向 */}
        {primers.map((primer) => {
          const x1 = Math.max(PADDING, primer.x1);
          const x2 = Math.min(size.w - PADDING, primer.x2);
          if (x2 <= x1) {
            return null;
          }
          const w = Math.max(6, x2 - x1);
          const barH = 6;
          const forward = primer.strand !== -1;
          const barTop = forward ? axisY - 13 : axisY + 8;
          const head = Math.min(6, Math.max(3, w * 0.4));
          const d = forward
            ? `M${x1},${barTop + barH} L${x1},${barTop} L${x1 + w - head},${barTop} L${x1 + w},${barTop + barH} Z`
            : `M${x1},${barTop} L${x1 + w},${barTop} L${x1 + w},${barTop + barH} L${x1 + head},${barTop + barH} Z`;
          // 绿色细线覆盖整条斜边并沿斜边延伸（正向向左上、反向向右下），交界处无凸起
          const norm = Math.hypot(head, barH) || 1;
          const ux = head / norm;
          const uy = barH / norm;
          const ext = 8;
          const into = 1.5;
          const tail = forward
            ? {
                x1: x1 + w - ux * into,
                y1: barTop + barH - uy * into,
                x2: x1 + w - head - ux * ext,
                y2: barTop - uy * ext,
              }
            : {
                x1: x1 + ux * into,
                y1: barTop + uy * into,
                x2: x1 + head + ux * ext,
                y2: barTop + barH + uy * ext,
              };
          return (
            <g key={primer.id} onClick={() => props.onSelect(primer.id)} style={{ cursor: 'pointer' }}>
              <path d={d} fill={primer.color} />
              <line
                x1={tail.x1}
                y1={tail.y1}
                x2={tail.x2}
                y2={tail.y2}
                stroke={primer.color}
                strokeWidth={1.2}
                strokeLinecap="round"
              />
              <text
                x={(x1 + x2) / 2}
                y={forward ? barTop - 3 : barTop + barH + 9}
                fontSize={8}
                fill={primer.color}
                textAnchor="middle"
              >
                {primer.name}
              </text>
            </g>
          );
        })}
        </g>
        </g>
        </g>
      </svg>

      {/* 底部横滑条：缩放后拖动查看视口（zoom = 1 时不显示） */}
      {scrollRange > 0 && (
        <Box
          onPointerDown={onScrollPointerDown}
          onPointerMove={onScrollPointerMove}
          onPointerUp={onScrollPointerUp}
          onPointerCancel={onScrollPointerUp}
          sx={{
            position: 'absolute',
            left: PADDING,
            width: innerW,
            bottom: reserveBottom + 6,
            height: 26,
            display: 'flex',
            alignItems: 'center',
            touchAction: 'none',
            cursor: 'pointer',
            zIndex: 2,
          }}
        >
          <Box
            sx={{
              position: 'relative',
              width: '100%',
              height: 3,
              borderRadius: 1.5,
              bgcolor: pal.border,
            }}
          >
            <Box
              sx={{
                position: 'absolute',
                top: -2,
                left: thumbX,
                width: thumbW,
                height: 7,
                borderRadius: 3.5,
                bgcolor: pal.sub,
                opacity: 0.85,
              }}
            />
          </Box>
        </Box>
      )}
    </Box>
  );
}

export default LinearMap;

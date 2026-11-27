/**
 * 环状图谱（按 GenePad v0.7.12 安卓版 1:1 重做）。
 *
 * 视觉（对照 GenePad 截图 / 反编译源码 SequenceMap.tsx）：
 * - 双链骨架 = 两条同心圆（R ± 1.75，1.5px），不再画单环。
 * - 12 个 bp 数字沿环内侧（R − 14）切向排列；刻度线从 R 向内 6px。
 * - 特征画在骨架内侧的同心泳道（默认最多 3 条）；箭头形色块，长特征名称
 *   直接沿弧线写在色块内（textPath），写不下才引到环外标签环。
 * - 环外最多 2 圈标签：特征用彩色圆角框，酶名 / 引物名用文字 + 折线引线。
 * - 酶切位点 = 骨架外侧 1.6px 短刻线（单切点红、多切点灰），不再刷屏。
 * - 中心：`N bp` + `Circular`。
 *
 * 交互（与 GenePad 一致）：
 * - 单指拖动 = 平移；双指捏合 = 以双指中点为焦点缩放（0.5×–5×）；
 * - 双击 = 复位；点击 = 选中特征 / 引物；
 * - 缩放后仍可任意拖动查看局部（修复「只能在中心放大」）。
 */
import Box from '@mui/material/Box';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';

import { formatLength, groupThousands } from '../../core/format';
import { ENZYME_BY_NAME } from '../../data/enzymes';
import { t } from '../../i18n';
import {
  gpFeatureColor,
  gpFeatureColorDark,
  gpPalette,
  type GpPalette,
} from '../genepad/gp';
import type { MapLayers } from '../../store/uiStore';
import type { Feature, Primer, Range, SequenceDoc, Topology } from '../../types';
import type { MapEnzymeSite } from './enzymeDisplay';
import { useFeatureLabelLongPress } from './MapLabels';

export interface CircularMapProps {
  doc: SequenceDoc;
  layers: MapLayers;
  enzymeSites: readonly MapEnzymeSite[];
  selectedId: string | null;
  coverage: Range | null;
  mode: 'light' | 'dark';
  onSelect: (id: string | null) => void;
  /** 长按 DNA 双环后拖选的范围（end 不含），松手时上报 */
  onRangeSelect?: (range: Range) => void;
  /** 长按标注标签 / 色带：打开该标注的编辑弹层 */
  onFeatureLongPress?: (featureId: string) => void;
  onOverflow: (ids: string[]) => void;
  palette?: GpPalette;
  topology?: Topology;
  showEnzymeTicks?: boolean;
  resetSignal?: number;
  svgRef?: Ref<SVGSVGElement>;
  reservedTopPx?: number;
  reservedBottomPx?: number;
  /** 横屏时右侧控制面板预留宽度（>0 表示图谱只使用左侧区域） */
  reservedRightPx?: number;
  /** 旋转命令：seq 变化时按 dir 转一小步（1 = 顺时针，-1 = 逆时针；长按由页面连续下发） */
  rotateCommand?: { dir: 1 | -1; seq: number };
  /** 横屏顶部 chips 行实测尺寸：标签避让，避免文字钻到 chips 下面 */
  chipsPx?: { w: number; h: number };
  /**
   * 导出模式：视图强制回到默认（重置缩放）状态，并隐藏光标 / 框选等交互痕迹。
   * 导出瞬间由 MapPage 打开，取完 SVG 立即关闭。
   */
  exportMode?: boolean;
}

export const MAP_MIN_ZOOM = 0.5;
/** 放大上限：横屏/窄屏时图谱偏小，留足空间让用户能继续放大查看 */
export const MAP_MAX_ZOOM = 12;
const MIN_ZOOM = MAP_MIN_ZOOM;
const MAX_ZOOM = MAP_MAX_ZOOM;
const DOUBLE_TAP_MS = 320;
const TAP_SLOP = 9;
const MAJOR_TICKS = 12;
const MAX_FEATURE_LANES = 3;
const MAX_FEATURES = 120;
const MAX_PRIMERS = 80;
/** 视图内最多显示的酶名数量（与序列页 / 线形图谱一致） */
const MAX_ENZYME_LABELS = 8;
const LABEL_RINGS = 2;
const LABEL_H = 18;
const LABEL_GAP = 4;
const LABEL_FONT = 9.5;
const FEATURE_LABEL_FONT = 9.5;
const ENZYME_LABEL_FONT = 9.5;
const PRIMER_LABEL_FONT = 9.5;
const LABEL_PAD_X = 6;
const CANVAS_PAD = 3;
/** 旋转按钮单步角度（度）：点一下只转一点点，长按由页面每 70ms 重复下发 */
const ROTATE_STEP_DEG = 5;

/** 视图变换：screen = center + scale * (content − center) + pan */
interface Viewport {
  scale: number;
  panX: number;
  panY: number;
}

/** 导出固定视图：重置缩放后的默认状态 */
const DEFAULT_VIEW: Viewport = { scale: 1, panX: 0, panY: 0 };

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface FeatureBand {
  feature: Feature;
  lane: number;
  outerR: number;
  innerR: number;
  angleStart: number;
  angleSpan: number;
  midAngle: number;
  midR: number;
  hasInnerText: boolean;
  label: string;
}

interface PlacedLabel {
  id: string;
  kind: 'feature' | 'enzyme' | 'primer';
  text: string;
  color: string;
  angle: number;
  startRadius: number;
  textX: number;
  textY: number;
  anchor: 'start' | 'end';
  rect: Rect;
  leader: Array<[number, number, number, number]>;
  feature?: Feature;
  primer?: Primer;
}

const norm360 = (deg: number): number => ((deg % 360) + 360) % 360;

/** 0° 在 12 点、顺时针 */
function polar(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function angleOfBase(base: number, len: number): number {
  if (len <= 0) {
    return -90;
  }
  return -90 + (360 * base) / len;
}

function angleSpanOf(start: number, end: number, len: number): number {
  if (len <= 0) {
    return 0;
  }
  let span = ((end - start) / len) * 360;
  if (span <= 0) {
    span += 360;
  }
  return Math.min(359.9, span);
}

/** 坐标刻度取整：1 / 2 / 2.5 / 5 × 10ⁿ，例如 5365 bp → 500，3000 bp → 250 */
function niceTickStep(target: number): number {
  if (!Number.isFinite(target) || target <= 0) {
    return 1;
  }
  const pow = 10 ** Math.floor(Math.log10(target));
  const norm = target / pow;
  const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return Math.max(1, Math.round(mult * pow));
}

/** 文字宽估算：ASCII 0.6×字号，CJK 1×字号 */
function textWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) {
    width += char.charCodeAt(0) > 255 ? fontSize : fontSize * 0.6;
  }
  return width;
}

/** 截断到指定宽度 */
function truncate(text: string, maxWidth: number, fontSize: number): string {
  if (textWidth(text, fontSize) <= maxWidth) {
    return text;
  }
  let out = '';
  for (const char of text) {
    if (textWidth(`${out}${char}…`, fontSize) > maxWidth) {
      break;
    }
    out += char;
  }
  return `${out}…`;
}

function rectsOverlap(a: Rect, b: Rect, tol = 1): boolean {
  return (
    Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > tol &&
    Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > tol
  );
}

function segCrossesRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: Rect,
): boolean {
  // 快速排除
  if (
    Math.max(x1, x2) < r.x1 ||
    Math.min(x1, x2) > r.x2 ||
    Math.max(y1, y2) < r.y1 ||
    Math.min(y1, y2) > r.y2
  ) {
    return false;
  }
  const inside = (x: number, y: number): boolean =>
    x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
  if (inside(x1, y1) || inside(x2, y2)) {
    return true;
  }
  const cross = (
    px: number, py: number, qx: number, qy: number, rx: number, ry: number,
  ): number => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = cross(r.x1, r.y1, r.x2, r.y1, x1, y1);
  const d2 = cross(r.x1, r.y1, r.x2, r.y1, x2, y2);
  const d3 = cross(r.x2, r.y1, r.x2, r.y2, x1, y1);
  const d4 = cross(r.x2, r.y1, r.x2, r.y2, x2, y2);
  const d5 = cross(r.x2, r.y2, r.x1, r.y2, x1, y1);
  const d6 = cross(r.x2, r.y2, r.x1, r.y2, x2, y2);
  const d7 = cross(r.x1, r.y2, r.x1, r.y1, x1, y1);
  const d8 = cross(r.x1, r.y2, r.x1, r.y1, x2, y2);
  return (
    ((d1 > 0) !== (d2 > 0)) ||
    ((d3 > 0) !== (d4 > 0)) ||
    ((d5 > 0) !== (d6 > 0)) ||
    ((d7 > 0) !== (d8 > 0))
  );
}

/** 两条弧的角度区间是否相交（跨度 < 360） */
function spansOverlap(aStart: number, aSpan: number, bStart: number, bSpan: number): boolean {
  if (aSpan >= 359.9 || bSpan >= 359.9) {
    return true;
  }
  const a0 = norm360(aStart);
  const b0 = norm360(bStart);
  const inSpan = (x: number, start: number, span: number): boolean => norm360(x - start) < span;
  return inSpan(a0, b0, bSpan) || inSpan(b0, a0, aSpan);
}

/** 环形扇区 path */
function ringSector(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  span: number,
): string {
  const end = startAngle + span;
  const p1 = polar(cx, cy, outerR, startAngle);
  const p2 = polar(cx, cy, outerR, end);
  const p3 = polar(cx, cy, innerR, end);
  const p4 = polar(cx, cy, innerR, startAngle);
  const large = span > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * 特征箭头带：正链在末端收成尖头，负链在起点收成尖头，无方向 = 平头。
 */
function featureBand(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  span: number,
  strand: 1 | -1 | 0,
): string {
  if (span >= 359.9) {
    return ringSector(cx, cy, innerR, outerR, startAngle, span);
  }
  const midR = (innerR + outerR) / 2;
  const headDeg = Math.min(span * 0.45, ((outerR - innerR) * 0.95) / midR * (180 / Math.PI));
  if (strand === 0 || headDeg <= 0.05) {
    return ringSector(cx, cy, innerR, outerR, startAngle, span);
  }
  const headStart = strand === 1 ? startAngle + span - headDeg : startAngle;
  const headEnd = strand === 1 ? startAngle + span : startAngle + headDeg;
  const tip = polar(cx, cy, midR, strand === 1 ? headEnd : startAngle);
  const large = span > 180 ? 1 : 0;
  if (strand === 1) {
    const o1 = polar(cx, cy, outerR, startAngle);
    const o2 = polar(cx, cy, outerR, headStart);
    const i2 = polar(cx, cy, innerR, headStart);
    const i1 = polar(cx, cy, innerR, startAngle);
    return [
      `M ${o1.x.toFixed(2)} ${o1.y.toFixed(2)}`,
      `A ${outerR} ${outerR} 0 ${large} 1 ${o2.x.toFixed(2)} ${o2.y.toFixed(2)}`,
      `L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
      `L ${i2.x.toFixed(2)} ${i2.y.toFixed(2)}`,
      `A ${innerR} ${innerR} 0 ${large} 0 ${i1.x.toFixed(2)} ${i1.y.toFixed(2)}`,
      'Z',
    ].join(' ');
  }
  const o1 = polar(cx, cy, outerR, headEnd);
  const o2 = polar(cx, cy, outerR, startAngle + span);
  const i2 = polar(cx, cy, innerR, startAngle + span);
  const i1 = polar(cx, cy, innerR, headEnd);
  return [
    `M ${o1.x.toFixed(2)} ${o1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${o2.x.toFixed(2)} ${o2.y.toFixed(2)}`,
    `L ${i2.x.toFixed(2)} ${i2.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${i1.x.toFixed(2)} ${i1.y.toFixed(2)}`,
    `L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/** 环状图谱 */
export function CircularMap(props: CircularMapProps): JSX.Element {
  const pal = props.palette ?? gpPalette(props.mode);
  const dark = props.mode === 'dark';
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 320, h: 320 });
  const [viewState, setView] = useState<Viewport>({ scale: 1, panX: 0, panY: 0 });
  /** 图谱旋转角度（度）：只转显示，不改序列坐标 */
  const [rotationState, setRotation] = useState(0);
  /**
   * 导出视图：固定为「重置缩放」后的默认视图（scale=1、无平移、无旋转），
   * 与用户当前放大/平移/旋转状态无关；导出瞬间由 MapPage 打开。
   */
  const exporting = props.exportMode === true;
  const view = exporting ? DEFAULT_VIEW : viewState;
  const rotation = exporting ? 0 : rotationState;

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    panX: number;
    panY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const tapRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const movedRef = useRef(0);
  /** 点 DNA 环后的位置光标（0-based） */
  const [cursorBase, setCursorBase] = useState<number | null>(null);
  /** 长按拖选中的范围；松手后保留在图谱上，切到序列页可查看该段 */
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

  // 容器尺寸：useLayoutEffect 在首帧绘制前量出真实宽高，
  // 避免先按 320×320 画一个小圆、下一帧再放大。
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

  const resetSignal = props.resetSignal ?? 0;
  useEffect(() => {
    if (resetSignal > 0) {
      setView({ scale: 1, panX: 0, panY: 0 });
      setRotation(0);
    }
  }, [resetSignal]);

  // 横竖屏切换：复位视图，避免横屏放大/平移残留导致竖屏下质粒被裁切（竖屏 bug）
  // 注意：软键盘弹出会让容器高度骤减，这不是横竖屏切换，必须跳过，否则会莫名重置缩放
  const orientationRef = useRef<'portrait' | 'landscape' | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const keyboardOpen = vv !== null && vv !== undefined && window.innerHeight - vv.height > 100;
    if (keyboardOpen) {
      return;
    }
    const next = size.w >= size.h ? 'landscape' : 'portrait';
    if (orientationRef.current !== null && orientationRef.current !== next) {
      setView({ scale: 1, panX: 0, panY: 0 });
      setRotation(0);
    }
    orientationRef.current = next;
  }, [size.w, size.h]);

  // 旋转按钮：每次点按转一小步（长按由页面连续下发），旋转中心始终是圆环中心
  const rotateSeq = props.rotateCommand?.seq ?? 0;
  const rotateDirRef = useRef<1 | -1>(1);
  rotateDirRef.current = props.rotateCommand?.dir ?? 1;
  useEffect(() => {
    if (rotateSeq <= 0) {
      return;
    }
    setRotation((current) => norm360(current + rotateDirRef.current * ROTATE_STEP_DEG));
  }, [rotateSeq]);

  // ---- 布局参数（GenePad：环半径按可用空间和标签环反推） ----
  const reserveTop = props.reservedTopPx ?? 0;
  const reserveBottom = props.reservedBottomPx ?? 0;
  const reserveRight = props.reservedRightPx ?? 0;
  // 横屏：高度只有竖屏的一半，顶部 chips 允许与图谱重叠；标签改为 2 圈，
  // 相互压住的标注往外叠一层，而不是直接隐藏（用户要求「一层叠一层」）
  const landscape = reserveRight > 0;
  const topPad = landscape ? 4 : reserveTop;
  const availW = Math.max(80, size.w - reserveRight);
  const availH = Math.max(80, size.h - topPad - reserveBottom);
  const labelRings = landscape ? 2 : LABEL_RINGS;
  const labelReserve = landscape
    ? 2 * (LABEL_H + LABEL_GAP) + 8
    : LABEL_RINGS * (LABEL_H + LABEL_GAP) + 20;
  // 默认大小横竖屏一致：基准取设备短边（旋转屏幕时不变），不再随容器短边变化；
  // 再受容器长边约束，避免平板 / 分屏下算得过大。
  const deviceShort = Math.min(
    typeof window === 'undefined' ? size.w : window.screen?.width ?? size.w,
    typeof window === 'undefined' ? size.h : window.screen?.height ?? size.h,
  );
  const baseSide = Math.min(Math.max(240, deviceShort), Math.max(availW, availH));
  const maxRadius = Math.max(40, Math.min(availW / 2 - 10, baseSide / 2 - 10));
  const radius = Math.max(46, Math.min(baseSide * 0.4, maxRadius - labelReserve));
  const cx = availW / 2 + (landscape ? 12 : 0);
  const cy = topPad + availH / 2;

  const seqLength = Math.max(1, props.doc.seqLength);
  /** 显示角度 = 序列角度 + 视图旋转。旋转只改角度、不改序列坐标，文字因此不会跟着转 */
  const ang = useCallback(
    (base: number): number => norm360(angleOfBase(base, seqLength) + rotation),
    [seqLength, rotation],
  );
  const features = useMemo(
    () =>
      props.doc.features
        .filter((f) => f.end !== f.start && f.hidden !== true && f.hideOnMap !== true)
        .slice(0, MAX_FEATURES),
    [props.doc.features],
  );
  const primers = useMemo(
    () => props.doc.primers.filter((p) => p.hideOnMap !== true).slice(0, MAX_PRIMERS),
    [props.doc.primers],
  );

  // 放大补偿：色块厚度与所有描边都按 1/scale 变细，
  // 屏幕上的厚度/线宽因此保持恒定（厚度≈带内 9px 文字高度），弧长不变。
  const thinK = 1 / Math.max(1, view.scale);
  const trackW = 11 * thinK;
  const trackGap = 6 * thinK;
  const featureTop = radius - 32 * thinK;
  /** 带内文字在屏幕上恒定字号，放大后不会跟着撑成巨字 */
  const inBandTextScale = 1 / Math.max(1, view.scale);

  // ---- 特征泳道分配（长特征优先；跨度重叠的进下一道） ----
  const bands = useMemo<FeatureBand[]>(() => {
    const lanes: Array<Array<{ start: number; span: number }>> = [];
    const sorted = [...features].sort((a, b) => {
      const lenA = a.end - a.start;
      const lenB = b.end - b.start;
      return lenB - lenA || a.name.localeCompare(b.name);
    });
    const out: FeatureBand[] = [];
    for (const feature of sorted) {
      const anchor = Math.min(feature.start, feature.end);
      const angleStart = ang(anchor);
      const angleSpan = angleSpanOf(feature.start, feature.end, seqLength);
      if (angleSpan <= 0.05) {
        continue;
      }
      let lane = 0;
      while (
        lane < MAX_FEATURE_LANES &&
        lanes[lane]?.some((item) => spansOverlap(angleStart, angleSpan, item.start, item.span))
      ) {
        lane += 1;
      }
      if (lane >= MAX_FEATURE_LANES) {
        lane = MAX_FEATURE_LANES - 1;
      }
      (lanes[lane] ??= []).push({ start: angleStart, span: angleSpan });
      const outerR = featureTop - lane * (trackW + trackGap);
      const innerR = Math.max(radius * 0.18, outerR - trackW);
      if (outerR - innerR <= 0.4) {
        continue;
      }
      const midR = (outerR + innerR) / 2;
      const midAngle = norm360(angleStart + angleSpan / 2);
      // 屏幕弧长：放大后弧长按倍率变长，而带内字号恒为 9px，
      // 所以「名字能否写进色块」必须按屏幕宽度判断（否则放大后也不展开）。
      const arcScreen = ((midR * angleSpan * Math.PI) / 180) * Math.max(1, view.scale);
      const label = feature.name || 'Feature';
      // 「名字能否写进色块」按屏幕宽度判断：放大后弧长按倍率变长，带内字号恒为 9px。
      // 截断后至少保留 60% 的字符才写进色块：像「st…」这种半截文字既难看也没信息量，
      // 直接走环外标签。
      const innerLabel = truncate(label, Math.max(20, arcScreen - 8), 9);
      const keptWidth = textWidth(innerLabel, 9);
      const hasInnerText =
        arcScreen >= keptWidth + 6 && keptWidth >= textWidth(label, 9) * 0.6;
      out.push({
        feature,
        lane,
        outerR,
        innerR,
        angleStart,
        angleSpan,
        midAngle,
        midR,
        hasInnerText,
        label: innerLabel,
      });
    }
    return out;
  }, [features, ang, seqLength, featureTop, trackW, trackGap, radius, view.scale]);

  const usedLanes = bands.reduce((max, band) => Math.max(max, band.lane + 1), 1);
  const innerMost = featureTop - (usedLanes - 1) * (trackW + trackGap) - trackW;

  // ---- 引物弧：屏幕弧长放得下名字时，直接把名字写进色带（不再引到环外） ----
  const primerArcs = useMemo(() => {
    if (!props.layers.primers) {
      return [];
    }
    return primers.map((primer) => {
      const angle = ang(primer.bindStart);
      const span = Math.max(1.2, angleSpanOf(primer.bindStart, primer.bindEnd, seqLength));
      const midAngle = norm360(angle + span / 2);
      // 屏幕弧长：半径与缩放一起参与换算，放大后原本写不下的短引物也能内嵌
      const screenArc = ((radius + 8) * span * Math.PI * view.scale) / 180;
      const hasInnerText = props.layers.labels && screenArc >= textWidth(primer.name, 8) + 10;
      const innerR = hasInnerText ? radius + 4 * thinK : radius + 6 * thinK;
      const outerR = hasInnerText ? radius + 11.5 * thinK : radius + 8.2 * thinK;
      const midR = (innerR + outerR) / 2;
      // 屏幕下半圈切向文字会倒置：改为从终点向起点排，保持可读
      const bottomHalf = midAngle > 0 && midAngle < 180;
      return {
        primer,
        midAngle,
        hasInnerText,
        path: ringSector(cx, cy, innerR, outerR, angle, span),
        textPath: bottomHalf
          ? ringSectorPathCenterReverse(cx, cy, midR + 2.8 * inBandTextScale, angle, span)
          : ringSectorPathCenter(cx, cy, midR - 2.8 * inBandTextScale, angle, span),
        color:
          primer.color ||
          (primer.strand === -1
            ? (dark ? '#5B90F5' : '#2563EB')
            : dark ? '#3FAE63' : '#16A34A'),
      };
    });
  }, [
    primers,
    props.layers.primers,
    props.layers.labels,
    cx,
    cy,
    radius,
    seqLength,
    dark,
    thinK,
    ang,
    view.scale,
    inBandTextScale,
  ]);

  const featureColorOf = useCallback(
    (feature: Feature): string =>
      feature.color ||
      (dark ? gpFeatureColorDark(feature.type, feature.strand) : gpFeatureColor(feature.type, feature.strand)),
    [dark],
  );

  // ---- 环外标签布局（特征 / 引物 / 酶名共用 2 圈） ----
  const labelLayout = useMemo(() => {
    interface Candidate {
      id: string;
      kind: 'feature' | 'enzyme' | 'primer';
      text: string;
      color: string;
      angle: number;
      startRadius: number;
      /** 环内侧标签的引线起点（色带内缘）；缺省表示只能排环外 */
      insideRadius?: number;
      priority: number;
      feature?: Feature;
      primer?: Primer;
    }
    const candidates: Candidate[] = [];
    const hiddenIds: string[] = [];
    const hiddenLabels: string[] = [];

    // 1) 特征：只有写不进弧内的才外置
    for (const band of props.layers.labels ? bands : []) {
      if (band.hasInnerText) {
        continue;
      }
      candidates.push({
        id: band.feature.id,
        kind: 'feature',
        text: truncate(band.feature.name || 'Feature', 90, FEATURE_LABEL_FONT),
        color: featureColorOf(band.feature),
        angle: band.midAngle,
        // 色带恒在环内侧 32px 处（已按缩放补偿），引线从色带边缘起画即可
        startRadius: band.outerR,
        insideRadius: band.innerR,
        // 长特征优先占标签位：Express protein / CDD3 这类长注释先显示，
        // 极短的 start/stop codon 排最后，位置不够时进 +N 折叠
        priority:
          30 + 20 * (1 - Math.min(1, (band.feature.end - band.feature.start) / 2000)),
        feature: band.feature,
      });
    }

    // 2) 引物：名字已经写进弧内的不再外置
    for (const item of primerArcs) {
      if (item.hasInnerText) {
        continue;
      }
      const primer = item.primer;
      candidates.push({
        id: primer.id,
        kind: 'primer',
        text: truncate(primer.name, 60, PRIMER_LABEL_FONT),
        color: item.color,
        angle: norm360(ang(primer.strand === -1 ? primer.bindEnd : primer.bindStart)),
        startRadius: radius + 8 * thinK,
        priority: 60,
        primer,
      });
    }

    // 3) 酶名：同一位点合并；优先当前屏幕视图内的位点（放大/平移后随视图换一批），
    //    视图内按单切点优先、常用酶优先，最多 8 个
    if (props.layers.enzymes && (props.showEnzymeTicks ?? true)) {
      const byBase = new Map<number, MapEnzymeSite[]>();
      for (const site of props.enzymeSites) {
        const list = byBase.get(site.base) ?? [];
        list.push(site);
        byBase.set(site.base, list);
      }
      const enzymeCandidates = [...byBase.entries()]
        .map(([base, sites]) => {
          const names = [...new Set(sites.map((site) => site.name))];
          const count = Math.max(...sites.map((site) => site.count ?? 1));
          const common = names.some((name) => ENZYME_BY_NAME.get(name)?.common === true);
          // 位点在当前屏幕快照视图内 → 优先给名字（用户看得见的地方才需要标注）
          const p = polar(cx, cy, radius + 6 * thinK, ang(base));
          const sx = (p.x - cx) * view.scale + cx + view.panX;
          const sy = (p.y - cy) * view.scale + cy + view.panY;
          const inView = sx >= 0 && sx <= availW && sy >= 0 && sy <= size.h;
          return { base, names, count, common, inView };
        })
        .sort((a, b) => {
          if (a.inView !== b.inView) {
            return a.inView ? -1 : 1;
          }
          const scoreA = (a.count === 1 ? 2 : 0) + (a.common ? 1 : 0);
          const scoreB = (b.count === 1 ? 2 : 0) + (b.common ? 1 : 0);
          return scoreB - scoreA || a.base - b.base;
        });
      const shown = enzymeCandidates.slice(0, MAX_ENZYME_LABELS);
      for (const item of shown) {
        const text =
          item.names.length <= 2
            ? item.names.join('/')
            : `${item.names[0]} +${item.names.length - 1}`;
        candidates.push({
          id: `enzyme:${item.base}`,
          kind: 'enzyme',
          text,
          color: item.count === 1 ? pal.red : pal.sub,
          angle: ang(item.base),
          startRadius: radius + 4 * thinK,
          // 放大后环外标签位不够：允许酶名排到环内侧（引线从骨架内缘起画，不横穿骨架）
          insideRadius: radius - 4 * thinK,
          // 酶名优先于特征外置标签：手动只勾了 1 个酶时必须能看见
          priority: item.count === 1 ? 12 : 22,
        });
      }
      if (enzymeCandidates.length > shown.length) {
        hiddenLabels.push(`+${enzymeCandidates.length - shown.length}`);
      }
    }

    candidates.sort((a, b) => a.priority - b.priority);

    const placed: PlacedLabel[] = [];
    const placedRects: Rect[] = [];
    /** 屏幕坐标下的占位框：放大后标签间距变大，用它判断还能不能塞得下 */
    const placedScreenRects: Rect[] = [];
    // 标签圈紧贴圆环：偏移与圈间距都按 1/scale 补偿，放大后不会飞到环外很远
    const ring0 = radius + 20 * thinK;
    const ringStep = 26 * thinK;
    const sc = view.scale;
    // 放大后环内是大片空白：环外放不下（或已到屏幕外）的标签改排到环内侧、
    // 紧贴色带，引线不会横穿骨架，也不会整条消失。1× 时保持原样不占环内。
    const ringSlots: Array<{ r: number; inside: boolean }> = [];
    if (sc > 1.2) {
      // 放大后优先环内：引线更短、也不会横穿骨架；内部空间大，多给几圈
      const inside0 = innerMost - 20 * thinK;
      for (let ring = 0; ring < 8; ring += 1) {
        const r = inside0 - ring * ringStep;
        if (r < radius * 0.2) {
          break;
        }
        ringSlots.push({ r, inside: true });
      }
    }
    // 放大后屏幕可视范围变大，环外可容纳更多圈标签（否则高倍放大时酶名互相碰撞被丢弃）
    const outsideRings = sc > 1.2 ? Math.max(labelRings, 6) : labelRings;
    for (let ring = 0; ring < outsideRings; ring += 1) {
      ringSlots.push({ r: ring0 + ring * ringStep, inside: false });
    }
    const toSX = (x: number): number => (x - cx) * sc + cx + view.panX;
    const toSY = (y: number): number => (y - cy) * sc + cy + view.panY;
    /** 标签渲染时会按 1/scale 反向缩放，所以屏幕尺寸 = 内容尺寸 × min(1, scale) */
    const k = Math.min(1, sc);
    const toScreen = (r: Rect, anchorX: number, anchorY: number): Rect => {
      const ax = toSX(anchorX);
      const ay = toSY(anchorY);
      return {
        x1: ax + (r.x1 - anchorX) * k,
        y1: ay + (r.y1 - anchorY) * k,
        x2: ax + (r.x2 - anchorX) * k,
        y2: ay + (r.y2 - anchorY) * k,
      };
    };
    // 横屏 chips 行是屏幕固定层，标签不得压到它
    const chips = props.chipsPx;
    const chipsRect: Rect | null =
      chips !== undefined && view.scale === 1 && view.panX === 0 && view.panY === 0
        ? { x1: 4, y1: 4, x2: 8 + chips.w + 4, y2: 8 + chips.h + 4 }
        : null;
    for (const candidate of candidates) {
      const width = textWidth(candidate.text, candidate.kind === 'feature' ? FEATURE_LABEL_FONT : LABEL_FONT) +
        (candidate.kind === 'feature' ? LABEL_PAD_X * 2 : 6);
      let done = false;
      /** 是否有至少一个候选位置落在可视区内（全是屏幕外的标签不计入 +N） */
      let tried = false;
      for (const slot of ringSlots) {
        if (done) {
          break;
        }
        // 酶 / 引物没有「色带内缘」，不能排到环内（引线会横穿骨架）
        if (slot.inside && candidate.insideRadius === undefined) {
          continue;
        }
        const ringR = slot.r;
        const p = polar(cx, cy, ringR, candidate.angle);
        const preferRight = Math.cos((candidate.angle * Math.PI) / 180) >= 0;
        // 先按常规侧放置；贴屏幕边缘被裁掉时翻转文字侧重试（否则该酶名会整条消失）
        for (const flip of [false, true]) {
          const onRight = flip ? !preferRight : preferRight;
          // 文字与环的间隙也按 1/scale 补偿，放大后不会横向甩出去很远
          const textX = onRight ? p.x + 6 * thinK : p.x - 6 * thinK;
          const rect: Rect = {
            x1: onRight ? textX - 2 : textX - width,
            y1: p.y - LABEL_H / 2,
            x2: onRight ? textX + width : textX + 2,
            y2: p.y + LABEL_H / 2,
          };
          const screenRect = toScreen(rect, textX, p.y);
          if (
            screenRect.x1 < CANVAS_PAD ||
            screenRect.x2 > availW - CANVAS_PAD ||
            screenRect.y1 < CANVAS_PAD ||
            screenRect.y2 > size.h - CANVAS_PAD
          ) {
            // 只有「贴边被裁」才值得翻转；碰撞类失败翻转也无解
            continue;
          }
          tried = true;
          if (chipsRect !== null && rectsOverlap(screenRect, chipsRect, 0)) {
            break;
          }
          if (placedScreenRects.some((other) => rectsOverlap(screenRect, other, 2))) {
            break;
          }
          // 环内标签从色带内缘起线；环外标签从色带外缘起线
          const edgeRadius =
            slot.inside && candidate.insideRadius !== undefined
              ? candidate.insideRadius
              : candidate.startRadius;
          const startP = polar(cx, cy, edgeRadius, candidate.angle);
          const bendP = polar(cx, cy, ringR, candidate.angle);
          const edgeX = onRight ? rect.x1 - 1 : rect.x2 + 1;
          const leader: Array<[number, number, number, number]> = [
            [startP.x, startP.y, bendP.x, bendP.y],
            [bendP.x, bendP.y, edgeX, p.y],
          ];
          if (
            !slot.inside &&
            placedRects.some((other) =>
              leader.some(([x1, y1, x2, y2]) => segCrossesRect(x1, y1, x2, y2, other)),
            )
          ) {
            break;
          }
          placed.push({
            id: candidate.id,
            kind: candidate.kind,
            text: candidate.text,
            color: candidate.color,
            angle: candidate.angle,
            startRadius: edgeRadius,
            textX,
            textY: p.y,
            anchor: onRight ? 'start' : 'end',
            rect,
            leader,
            feature: candidate.feature,
            primer: candidate.primer,
          });
          placedRects.push(rect);
          placedScreenRects.push(screenRect);
          done = true;
          break;
        }
      }
      if (!done && tried) {
        if (candidate.kind !== 'enzyme') {
          hiddenIds.push(candidate.id);
        }
      }
    }
    return { placed, hiddenIds, hiddenLabels };
  }, [
    bands,
    primerArcs,
    ang,
    props.enzymeSites,
    props.layers.labels,
    props.layers.enzymes,
    props.layers.primers,
    props.showEnzymeTicks,
    seqLength,
    radius,
    cx,
    cy,
    size.w,
    size.h,
    availW,
    labelRings,
    props.chipsPx,
    thinK,
    view.scale,
    view.panX,
    view.panY,
    pal.red,
    pal.sub,
    dark,
    featureColorOf,
  ]);

  // ---- 手势 ----
  const resetView = useCallback(() => setView({ scale: 1, panX: 0, panY: 0 }), []);

  /** 屏幕坐标 → 序列角度 / 半径（内容坐标，单位随缩放还原） */
  const pointInfo = useCallback(
    (clientX: number, clientY: number): { base: number; dist: number } | null => {
      const el = containerRef.current;
      if (el === null) {
        return null;
      }
      const rect = el.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      // 先按缩放/平移还原；内容坐标本身不旋转，显示角度减去旋转角即序列角度
      const dx = (sx - cx - view.panX) / view.scale;
      const dy = (sy - cy - view.panY) / view.scale;
      let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      // angleOfBase() 以 12 点为 0bp：atan2 的 0° 在 3 点方向，需 +90° 还原。
      // 之前写成 -90° 会让点击位置恰好偏到圆心对称的 180° 对侧。
      angle = norm360(angle + 90 - rotation);
      return {
        base: Math.min(seqLength - 1, Math.max(0, Math.floor((angle / 360) * seqLength))),
        dist: Math.hypot(dx, dy),
      };
    },
    [cx, cy, seqLength, view, rotation],
  );

  const selectAt = useCallback(
    (clientX: number, clientY: number): void => {
      const info = pointInfo(clientX, clientY);
      if (info === null) {
        props.onSelect(null);
        return;
      }
      const { base, dist } = info;
      const px = 1 / Math.max(0.01, view.scale);
      const inRange = (start: number, end: number): boolean =>
        end > seqLength
          ? base >= start || base < end - seqLength
          : base >= start && base < end;

      // 引物弧（骨架外侧 2–16px）优先，避免被旁边的 DNA 环命中抢走
      if (props.layers.primers) {
        const primer = primers.find(
          (item) =>
            inRange(item.bindStart, item.bindEnd) &&
            dist >= radius + 2 * px &&
            dist <= radius + 16 * px,
        );
        if (primer !== undefined) {
          props.onSelect(primer.id);
          setCursorBase(null);
          return;
        }
      }

      // 标注色带：必须同时命中该条带的角度和半径泳道
      if (props.layers.features) {
        const band = bands.find(
          (item) =>
            inRange(item.feature.start, item.feature.end) &&
            dist >= item.innerR - 5 * px &&
            dist <= item.outerR + 5 * px,
        );
        if (band !== undefined) {
          props.onSelect(band.feature.id);
          setCursorBase(null);
          return;
        }
      }

      // DNA 双环：显示位置光标（不改变当前标注选择）
      if (Math.abs(dist - radius) <= 6 * px) {
        setCursorBase(base);
        setRangeSel(null);
        rangeSelRef.current = null;
        return;
      }

      // 其余都是空白：取消标注选择，并清掉光标/临时框选
      props.onSelect(null);
      setCursorBase(null);
      setRangeSel(null);
      rangeSelRef.current = null;
    },
    [bands, features, primers, props, pointInfo, radius, seqLength, view.scale],
  );

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    movedRef.current = 0;
    if (pointers.current.size === 1) {
      featureLabelPress.begin(event);
      dragRef.current = {
        x: event.clientX,
        y: event.clientY,
        panX: view.panX,
        panY: view.panY,
      };
      pinchRef.current = null;
      // 长按 DNA 双环 → 进入框选；按在其它区域仍是平移/点击
      clearLongPress();
      const info = pointInfo(event.clientX, event.clientY);
      if (info !== null && Math.abs(info.dist - radius) <= 8 / view.scale) {
        longPressStartRef.current = { x: event.clientX, y: event.clientY, base: info.base };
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
      // 双指捏合优先：取消标签长按、尚未触发的框选或正在进行的框选
      featureLabelPress.cancel();
      clearLongPress();
      if (selectingRef.current) {
        selectingRef.current = false;
        setRangeSel(null);
        rangeSelRef.current = null;
      }
      const [a, b] = [...pointers.current.values()];
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - (rect?.left ?? 0);
      const midY = (a.y + b.y) / 2 - (rect?.top ?? 0);
      pinchRef.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        scale: view.scale,
        panX: view.panX,
        panY: view.panY,
        midX,
        midY,
      };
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
    const el = containerRef.current;
    if (el === null) {
      return;
    }
    const rect = el.getBoundingClientRect();

    // 长按已触发：拖动只调整框选范围，不再平移图谱
    if (selectingRef.current) {
      const info = pointInfo(event.clientX, event.clientY);
      const start = longPressStartRef.current?.base;
      if (info !== null && start !== undefined) {
        const lo = Math.min(start, info.base);
        const hi = Math.max(start, info.base) + 1;
        if (lo !== rangeSelRef.current?.start || hi !== rangeSelRef.current?.end) {
          rangeMovedRef.current = true;
        }
        const next: Range = { start: lo, end: hi };
        rangeSelRef.current = next;
        setRangeSel(next);
        setCursorBase(info.base);
      }
      return;
    }

    // 长按计时中：移动超过阈值就当作平移/点击手势，取消长按
    if (longPressTimerRef.current !== null) {
      const start = longPressStartRef.current;
      if (
        start !== null &&
        Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) >= TAP_SLOP
      ) {
        clearLongPress();
      }
    }

    if (pointers.current.size === 2 && pinchRef.current !== null) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const nextScale = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, pinchRef.current.scale * (distance / Math.max(1, pinchRef.current.distance))),
      );
      const midX = (a.x + b.x) / 2 - rect.left;
      const midY = (a.y + b.y) / 2 - rect.top;
      // 以双指中点为焦点缩放：保持焦点下的图谱内容不动
      const start = pinchRef.current;
      const contentX = cx + (start.midX - cx - start.panX) / start.scale;
      const contentY = cy + (start.midY - cy - start.panY) / start.scale;
      const panX = midX - cx - nextScale * (contentX - cx);
      const panY = midY - cy - nextScale * (contentY - cy);
      setView({ scale: nextScale, panX, panY });
      movedRef.current += 16;
      return;
    }

    const drag = dragRef.current;
    if (drag === null) {
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    movedRef.current += Math.abs(dx) + Math.abs(dy);
    if (movedRef.current >= TAP_SLOP) {
      setView({ scale: view.scale, panX: drag.panX + dx, panY: drag.panY + dy });
    }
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
      // 与线性一致：松手后停留在图谱，范围不能随松手清掉。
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
      if (movedRef.current < TAP_SLOP) {
        const now = Date.now();
        const last = tapRef.current;
        if (
          last !== null &&
          now - last.at < DOUBLE_TAP_MS &&
          Math.abs(last.x - event.clientX) < 26 &&
          Math.abs(last.y - event.clientY) < 26
        ) {
          resetView();
          tapRef.current = null;
          return;
        }
        tapRef.current = { at: now, x: event.clientX, y: event.clientY };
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

  // 桌面滚轮缩放（触屏不受影响）
  const onWheel = (event: React.WheelEvent<HTMLDivElement>): void => {
    const el = containerRef.current;
    if (el === null) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const nextScale = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, view.scale * Math.exp(-event.deltaY * 0.002)),
    );
    const contentX = cx + (px - cx - view.panX) / view.scale;
    const contentY = cy + (py - cy - view.panY) / view.scale;
    setView({
      scale: nextScale,
      panX: px - cx - nextScale * (contentX - cx),
      panY: py - cy - nextScale * (contentY - cy),
    });
  };

  // ---- 绘制数据 ----
  /** 放大分档：每跨一档，环上碱基刻度就加密一档（12 → 24 → 36 → 48 个参考位） */
  const tickTier = Math.min(4, Math.max(1, Math.round(view.scale)));
  const majorTicks = useMemo(() => {
    const out: Array<{ angle: number; label: number; x1: number; y1: number; x2: number; y2: number; tx: number; ty: number; rotate: number }> = [];
    if (seqLength <= 0) {
      return out;
    }
    // 与线性图谱一致：按 1/2/2.5/5 的整数步长取刻度（500 / 250 / 100…），
    // 不再用 seqLength/12 的平均值（5365 → 447 这种不整齐的编号）。
    const step = niceTickStep(seqLength / (MAJOR_TICKS * tickTier));
    for (let base = 0; base < seqLength; base += step) {
      const angle = ang(base);
      const p1 = polar(cx, cy, radius, angle);
      const p2 = polar(cx, cy, radius - 6 * thinK, angle);
      // 编号紧贴刻度线：径向偏移随缩放补偿，放大后不会飘到环心
      const tp = polar(cx, cy, radius - 14 * thinK, angle);
      // 编号「贴着圆环」：沿切线方向排列（径向角 + 90°），下半圈翻正避免倒置
      const rawRotate = angle + 90;
      const normalized = ((rawRotate % 360) + 360) % 360;
      const rotate = normalized > 90 && normalized < 270 ? normalized - 180 : normalized;
      out.push({
        angle,
        label: base,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        tx: tp.x,
        ty: tp.y,
        rotate,
      });
    }
    return out;
  }, [cx, cy, radius, seqLength, tickTier, thinK, ang]);

  const enzymeTicks = useMemo(() => {
    if (!props.layers.enzymes || !(props.showEnzymeTicks ?? true)) {
      return [];
    }
    const out: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; color: string; single: boolean }> = [];
    for (const site of props.enzymeSites.slice(0, 2000)) {
      const angle = ang(site.base);
      const p1 = polar(cx, cy, radius + 2 * thinK, angle);
      const p2 = polar(cx, cy, radius + 4 * thinK, angle);
      const single = (site.count ?? 1) === 1;
      out.push({
        key: `${site.name}@${site.base}`,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        color: single ? pal.red : pal.sub,
        single,
      });
    }
    return out;
  }, [props.enzymeSites, props.layers.enzymes, props.showEnzymeTicks, cx, cy, radius, seqLength, pal.red, pal.sub, thinK, ang]);

  const selectedFeature = props.selectedId === null
    ? null
    : features.find((feature) => feature.id === props.selectedId) ?? null;

  const centerBig = Math.max(13, Math.min(23, radius * 0.14));
  const centerSmall = Math.max(9, Math.min(14, radius * 0.095));
  /**
   * 环外标签在屏幕上的字号恒定（1/scale 反向缩放）：
   * 放大时标签不会变粗变大，细节交给碱基刻度加密 + 展开更多标签。
   */
  const labelScale = Math.min(1, 1 / Math.max(1, view.scale));

  /** 带内文字能放多长：按屏幕可用的弧长换算回字号 9 的内容宽度 */
  const bandTextWidthLimit = (band: FeatureBand): number =>
    ((band.midR * band.angleSpan * Math.PI) / 180) * Math.max(1, view.scale) - 8;
  /** 放大后弧长变长，可在带内显示更完整（而不是更早截断）的特征名 */
  const bandTextOf = (band: FeatureBand): string => band.label;
  const bandFits = (band: FeatureBand): boolean =>
    textWidth(band.label, 9) <= bandTextWidthLimit(band);

  const showOverflow = labelLayout.hiddenIds.length > 0;

  // 位置光标 / 长按框选的几何数据（pointerEvents 全部关掉，避免挡住环和标注）
  const cursorAngle = cursorBase === null ? 0 : ang(cursorBase + 0.5);
  const cursorInner = polar(cx, cy, radius - 14 * thinK, cursorAngle);
  const cursorOuter = polar(cx, cy, radius + 16 * thinK, cursorAngle);
  const cursorDot = polar(cx, cy, radius, cursorAngle);
  const hasRange = rangeSel !== null && rangeSel.end > rangeSel.start;

  return (
    <Box
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onWheel={onWheel}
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
      <svg ref={props.svgRef} width={size.w} height={size.h} role="img" aria-label={t('map.title')}>
        {/* 旋转只作用于角度（见 ang()）：文字始终正立，旋转中心始终是圆环中心 */}
        <g
          data-map-content="1"
          transform={`translate(${cx + view.panX},${cy + view.panY}) scale(${view.scale}) translate(${-cx},${-cy})`}
        >
          {/* 双链骨架：GenePad 两条细圆（R ± 1.75） */}
          <circle cx={cx} cy={cy} r={radius + 1.75} fill="none" stroke={pal.text} strokeWidth={1.5 * thinK} />
          <circle cx={cx} cy={cy} r={radius - 1.75} fill="none" stroke={pal.text} strokeWidth={1.5 * thinK} />

          {/* 主刻度 + 碱基编号：放大时数量增多，数字尺寸按 1/scale 补偿保持清晰不粘连 */}
          {majorTicks.map((tick, tickIndex) => (
            <g key={`tick-${tickIndex}`}>
              <line
                x1={tick.x1}
                y1={tick.y1}
                x2={tick.x2}
                y2={tick.y2}
                stroke={pal.sub}
                strokeWidth={0.8 * thinK}
              />
              <g transform={`translate(${tick.tx},${tick.ty}) rotate(${tick.rotate}) scale(${1 / Math.max(1, view.scale)})`}>
                <text
                  x={0}
                  y={0}
                  fill={pal.sub}
                  fontSize={9}
                  fontWeight={400}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {tick.label}
                </text>
              </g>
            </g>
          ))}

          {/* 比对覆盖弧（骨架外侧浅蓝带） */}
          {props.coverage !== null && (
            <path
              d={ringSector(
                cx,
                cy,
                radius + 9 * thinK,
                radius + 15 * thinK,
                ang(props.coverage.start),
                Math.max(1, angleSpanOf(props.coverage.start, props.coverage.end, seqLength)),
              )}
              fill={pal.selection}
              opacity={0.45}
            />
          )}

          {/* 长按拖选的范围：环外亮色弧带（导出时不带交互痕迹） */}
          {!exporting && hasRange && rangeSel !== null && (
            <path
              d={ringSector(
                cx,
                cy,
                radius + 18 * thinK,
                radius + 24 * thinK,
                ang(rangeSel.start),
                Math.max(0.6, angleSpanOf(rangeSel.start, rangeSel.end, seqLength)),
              )}
              fill={pal.blue}
              opacity={0.55}
              stroke={pal.blue}
              strokeWidth={0.8 * thinK}
              pointerEvents="none"
            />
          )}

          {/* 点 DNA 环的位置光标：径向短线 + 环上圆点，位置数字显示在中心（导出时不带） */}
          {!exporting && cursorBase !== null && (
            <g pointerEvents="none">
              <line
                x1={cursorInner.x}
                y1={cursorInner.y}
                x2={cursorOuter.x}
                y2={cursorOuter.y}
                stroke={pal.blue}
                strokeWidth={1.4 * thinK}
                strokeLinecap="round"
              />
              <circle
                cx={cursorDot.x}
                cy={cursorDot.y}
                r={2.6 * thinK}
                fill={pal.canvas}
                stroke={pal.blue}
                strokeWidth={1.4 * thinK}
              />
            </g>
          )}

          {/* 引物弧（外圈色带）；放大后弧长够长时，名字直接写进色带，不再引到环外 */}
          {primerArcs.map((item) => {
            const safeId = item.primer.id.replace(/[^A-Za-z0-9_-]/g, '_');
            const textPathId = `gp-primer-arc-${safeId}`;
            return (
              <g key={`primer-arc-${item.primer.id}`}>
                <path
                  d={item.path}
                  fill={item.color}
                  opacity={item.primer.id === props.selectedId ? 1 : 0.85}
                  stroke="rgba(0,0,0,0.2)"
                  strokeWidth={0.4 * thinK}
                  style={{ cursor: 'pointer' }}
                  onClick={() => props.onSelect(item.primer.id)}
                />
                {item.hasInnerText && (
                  <>
                    <path
                      id={textPathId}
                      d={item.textPath}
                      fill="none"
                      stroke="none"
                      pointerEvents="none"
                    />
                    <text
                      fill="#FFFFFF"
                      stroke="rgba(17,24,39,0.35)"
                      strokeWidth={1.6 * inBandTextScale}
                      strokeLinejoin="round"
                      style={{ paintOrder: 'stroke', pointerEvents: 'none' }}
                      fontSize={8 * inBandTextScale}
                      fontWeight={700}
                    >
                      <textPath href={`#${textPathId}`} startOffset="50%" textAnchor="middle">
                        {item.primer.name}
                      </textPath>
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* 酶切短刻线（骨架外侧） */}
          {enzymeTicks.map((tick) => (
            <line
              key={`enz-${tick.key}`}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={tick.color}
              strokeWidth={1.5 * thinK}
              strokeLinecap="round"
              opacity={0.75}
            />
          ))}

          {/* 特征箭头带：骨架内侧同心泳道 */}
          {props.layers.features &&
            bands.map((band) => {
              const color = featureColorOf(band.feature);
              const active = band.feature.id === props.selectedId;
              const dimmed = props.selectedId !== null && !active;
              const pathId = `gp-feature-arc-${band.feature.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
              // 屏幕下半圈（0°–180°，0=右/90=下/180=左）切向朝左，文字会倒置：
              // 改为从终点向起点排，保持可读
              const bottomHalf = band.midAngle > 0 && band.midAngle < 180;
              return (
                <g key={`band-${band.feature.id}`}>
                  <path
                    d={featureBand(
                      cx,
                      cy,
                      band.innerR,
                      band.outerR,
                      band.angleStart,
                      band.angleSpan,
                      band.feature.strand === -1 ? -1 : band.feature.strand === 1 ? 1 : 0,
                    )}
                    fill={color}
                    opacity={dimmed ? 0.5 : active ? 1 : 0.85}
                    stroke={active ? pal.text : 'rgba(0,0,0,0.28)'}
                    strokeWidth={(active ? 1 : 0.4) * thinK}
                    style={{ cursor: 'pointer' }}
                    data-gp-feature={band.feature.id}
                    onClick={(event) => {
                      if (!featureLabelPress.click(event, band.feature.id)) {
                        props.onSelect(band.feature.id);
                      }
                    }}
                  />
                  {band.hasInnerText && props.layers.labels && bandFits(band) && (
                    <>
                      <path
                        id={pathId}
                        d={
                          bottomHalf
                            ? ringSectorPathCenterReverse(
                                cx,
                                cy,
                                // 文字基线下移半个字高：让字形在色块里视觉居中
                                band.midR + 3.2 * inBandTextScale,
                                band.angleStart,
                                band.angleSpan,
                              )
                            : ringSectorPathCenter(
                                cx,
                                cy,
                                band.midR - 3.2 * inBandTextScale,
                                band.angleStart,
                                band.angleSpan,
                              )
                        }
                        fill="none"
                        stroke="none"
                        pointerEvents="none"
                      />
                      <text
                        fill={dark ? '#F3F4F6' : '#111827'}
                        stroke={dark ? '#111827' : '#FFFFFF'}
                        strokeWidth={2.2 * inBandTextScale}
                        strokeLinejoin="round"
                        style={{ paintOrder: 'stroke', pointerEvents: 'none' }}
                        fontSize={9 * inBandTextScale}
                        fontWeight={600}
                        opacity={0.78}
                      >
                        <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
                          {bandTextOf(band)}
                        </textPath>
                      </text>
                    </>
                  )}
                </g>
              );
            })}

          {/* 选中特征强调：加一圈深色细线（GenePad 选中态） */}
          {selectedFeature !== null &&
            (() => {
              const band = bands.find((item) => item.feature.id === selectedFeature.id);
              if (band === undefined) {
                return null;
              }
              return (
                <path
                  d={ringSector(cx, cy, band.outerR + 1, band.outerR + 2, band.angleStart, band.angleSpan)}
                  fill="none"
                  stroke={pal.text}
                  strokeWidth={1 * thinK}
                />
              );
            })()}

          {/* 标签引线（在文字下层） */}
          {labelLayout.placed.map((label) => (
            <g key={`leader-${label.id}`} pointerEvents="none">
              {label.leader.map(([x1, y1, x2, y2], index) => (
                <line
                  key={index}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={label.kind === 'feature' ? label.color : label.color}
                  strokeWidth={(label.kind === 'feature' ? 0.8 : 0.7) * thinK}
                  opacity={label.kind === 'feature' ? 0.8 : 0.65}
                />
              ))}
            </g>
          ))}

          {/* 环外标签：特征=彩色框；酶/引物=文字 */}
          {labelLayout.placed.map((label) => {
            if (label.kind === 'feature') {
              const width = label.rect.x2 - label.rect.x1;
              const anchorX = label.anchor === 'start' ? label.rect.x1 : label.rect.x2;
              return (
                <g
                  key={`label-${label.id}`}
                  style={{ cursor: 'pointer' }}
                  transform={
                    labelScale < 1
                      ? `translate(${anchorX},${label.textY}) scale(${labelScale}) translate(${-anchorX},${-label.textY})`
                      : undefined
                  }
                  data-gp-feature={label.id}
                  onClick={(event) => {
                    if (!featureLabelPress.click(event, label.id)) {
                      props.onSelect(label.id);
                    }
                  }}
                >
                  <rect
                    x={label.rect.x1}
                    y={label.rect.y1}
                    width={width}
                    height={LABEL_H}
                    rx={5}
                    fill={label.color}
                    stroke={dark ? '#FFFFFF' : '#9CA3AF'}
                    strokeWidth={0.8}
                    opacity={0.95}
                  />
                  <text
                    x={label.anchor === 'start' ? label.rect.x1 + LABEL_PAD_X : label.rect.x2 - LABEL_PAD_X}
                    y={label.textY}
                    fill={dark ? '#F9FAFB' : '#111827'}
                    fontSize={FEATURE_LABEL_FONT}
                    fontWeight={600}
                    textAnchor={label.anchor}
                    dominantBaseline="middle"
                  >
                    {label.text}
                  </text>
                </g>
              );
            }
            return (
              <g
                key={`label-${label.id}`}
                transform={
                  labelScale < 1
                    ? `translate(${label.textX},${label.textY}) scale(${labelScale}) translate(${-label.textX},${-label.textY})`
                    : undefined
                }
              >
                <text
                  x={label.textX}
                  y={label.textY}
                  fill={label.color}
                  stroke={pal.surface}
                  strokeWidth={2}
                  style={{ paintOrder: 'stroke', cursor: 'pointer' }}
                  fontSize={label.kind === 'enzyme' ? ENZYME_LABEL_FONT : PRIMER_LABEL_FONT}
                  fontWeight={label.kind === 'enzyme' ? 600 : 700}
                  textAnchor={label.anchor}
                  dominantBaseline="middle"
                  onClick={() => {
                    if (label.primer !== undefined) {
                      props.onSelect(label.primer.id);
                    }
                  }}
                >
                  {label.text}
                </text>
              </g>
            );
          })}

          {/* 中心：bp + 拓扑（GenePad 同款）；放大时按 1/scale 补偿，避免文字撑满整屏 */}
          <g transform={`translate(${cx},${cy}) scale(${1 / view.scale}) translate(${-cx},${-cy})`}>
            <text
              x={cx}
              y={cy}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={centerBig}
              fill={dark ? '#9CA3AF' : '#555555'}
              fontWeight={400}
            >
              {formatLength(props.doc.seqLength)}
            </text>
            <text
              x={cx}
              y={cy + centerBig + centerSmall * 0.55}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={centerSmall}
              fill={dark ? '#6B7280' : '#888888'}
            >
              {props.doc.topology === 'circular' ? 'Circular' : 'Linear'}
            </text>
            {!exporting && (cursorBase !== null || hasRange) && (
              <text
                x={cx}
                y={cy + centerBig + centerSmall * 1.85}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={Math.max(9, centerSmall * 0.9)}
                fontWeight={600}
                fill={pal.blue}
              >
                {hasRange && rangeSel !== null
                  ? `${groupThousands(rangeSel.start + 1)}–${groupThousands(rangeSel.end)} bp`
                  : `${groupThousands((cursorBase ?? 0) + 1)} bp`}
              </text>
            )}
          </g>

          {/* 放不下的标签：+N 徽标（点击展开） */}
          {showOverflow && (
            <g
              // `+N` 折叠入口固定屏幕尺寸：放大时不会变成巨大的圆挡住图谱
              transform={`translate(${cx},${cy}) scale(${1 / Math.max(1, view.scale)}) translate(${-cx},${-cy})`}
              style={{ cursor: 'pointer' }}
              onClick={() => props.onOverflow(labelLayout.hiddenIds)}
            >
              <circle
                cx={cx}
                cy={cy + Math.max(centerBig + centerSmall * 2 + 16, radius * 0.42)}
                r={11}
                fill={pal.blueSoft}
              />
              <text
                x={cx}
                y={cy + Math.max(centerBig + centerSmall * 2 + 16, radius * 0.42)}
                fill={pal.blue}
                fontSize={9}
                fontWeight={700}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {`+${labelLayout.hiddenIds.length}`}
              </text>
            </g>
          )}
        </g>
      </svg>
    </Box>
  );
}

/** 弧线中心线 path（textPath 用） */
function ringSectorPathCenter(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  span: number,
): string {
  const end = startAngle + span;
  const p1 = polar(cx, cy, r, startAngle);
  const p2 = polar(cx, cy, r, end);
  const large = span > 180 ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

/** 反向弧线（下半圈文字正立） */
function ringSectorPathCenterReverse(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  span: number,
): string {
  const end = startAngle + span;
  const p1 = polar(cx, cy, r, end);
  const p2 = polar(cx, cy, r, startAngle);
  const large = span > 180 ? 1 : 0;
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} 0 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
}

export default CircularMap;

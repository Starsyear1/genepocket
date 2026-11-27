/**
 * 图谱与序列视图几何（纯函数，ARCHITECTURE §5.6 / §6.1）。
 * 角度约定：0° 在 12 点方向，顺时针为正（与 SVG 的 y 轴向下配合）。
 */
import type { LabelInput, LabelLayoutItem, Point, Range, Rect, SeqLayout, SeqViewMode } from '../types';

/** 等宽字体字符宽 / 字号（Roboto Mono 实测） */
export const MONO_RATIO = 0.6;

/** 碱基下标 → 角度（度） */
export function angleOfBase(index: number, len: number, rotationDeg: number): number {
  if (len <= 0) {
    return -90 + rotationDeg;
  }
  return -90 + (360 * index) / len + rotationDeg;
}

/**
 * 极坐标 → 屏幕坐标。
 * 约定与 `angleOfBase` 一致：−90° = 12 点方向，角度增大顺时针（SVG 的 y 轴向下）。
 */
export function polarToXY(cx: number, cy: number, r: number, angleDeg: number): Point {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function norm360(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

/**
 * 弧 path。跨度 >= 359.99° 时拆成两段（SVG A 命令不能画整圆）。
 * startAngle / endAngle 可任意（跨 360、负数都行）。
 */
export function arcPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (Math.abs(sweep) >= 359.99) {
    const top = polarToXY(cx, cy, r, startAngle);
    const bottom = polarToXY(cx, cy, r, startAngle + 180);
    return [
      `M ${top.x.toFixed(2)} ${top.y.toFixed(2)}`,
      `A ${r} ${r} 0 1 1 ${bottom.x.toFixed(2)} ${bottom.y.toFixed(2)}`,
      `A ${r} ${r} 0 1 1 ${top.x.toFixed(2)} ${top.y.toFixed(2)}`,
    ].join(' ');
  }
  if (Math.abs(sweep) < 1e-6) {
    return '';
  }
  const p1 = polarToXY(cx, cy, r, startAngle);
  const p2 = polarToXY(cx, cy, r, endAngle);
  const largeArc = Math.abs(sweep) > 180 ? 1 : 0;
  const sweepFlag = sweep > 0 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
  ].join(' ');
}

/** 带方向箭头的弧（在 endAngle 处加三角） */
export function arrowArcPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  arrowSize = 7,
): string {
  const arc = arcPath(cx, cy, r, startAngle, endAngle);
  const aRad = (endAngle * Math.PI) / 180;
  const dirX = Math.cos(aRad);
  const dirY = Math.sin(aRad);
  const radX = Math.sin(aRad);
  const radY = -Math.cos(aRad);
  const tipX = cx + r * radX;
  const tipY = cy + r * radY;
  const backX = tipX - dirX * arrowSize;
  const backY = tipY - dirY * arrowSize;
  const halfW = arrowSize * 0.55;
  const p1x = backX + radX * halfW;
  const p1y = backY + radY * halfW;
  const p2x = backX - radX * halfW;
  const p2y = backY - radY * halfW;
  const tri = `M ${tipX.toFixed(2)} ${tipY.toFixed(2)} L ${p1x.toFixed(2)} ${p1y.toFixed(2)} L ${p2x.toFixed(2)} ${p2y.toFixed(2)} Z`;
  return arc.length > 0 ? `${arc} ${tri}` : tri;
}

/**
 * 屏幕坐标 → 原始屏幕角度（−90° = 12 点，顺时针，规范化到 [0,360)）。
 * `rotationDeg` 仅为 API 对称保留：旋转量由 `angleToBase` 扣除。
 */
export function screenToAngle(p: Point, cx: number, cy: number, rotationDeg = 0): number {
  void rotationDeg;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return norm360((Math.atan2(dy, dx) * 180) / Math.PI);
}

/** 屏幕角度 → 碱基下标（考虑旋转；+90 是把 -90°（12 点）偏移回 0） */
export function angleToBase(angleDeg: number, len: number, rotationDeg: number): number {
  if (len <= 0) {
    return 0;
  }
  const baseAngle = norm360(angleDeg - rotationDeg + 90);
  const idx = Math.floor((baseAngle / 360) * len);
  return Math.min(len - 1, Math.max(0, idx));
}

/** 点击命中一站式：屏幕点 → 碱基下标 */
export function hitTestBase(
  p: Point,
  cx: number,
  cy: number,
  len: number,
  rotationDeg: number,
): number {
  return angleToBase(screenToAngle(p, cx, cy, rotationDeg), len, rotationDeg);
}

export interface LabelLayoutOptions {
  cx: number;
  cy: number;
  radius: number;
  /** 径向层间距 px，默认 18 */
  laneGap?: number;
  /** 默认 6 */
  maxLanes?: number;
  /** 该层所需的最小角间隙（度）；不传则由 labelWidth 推算 */
  minAngularGapDeg?: (lane: number) => number;
  /** 文本宽度预算（必须外部用 canvas 预算并缓存，禁止逐帧测量） */
  labelWidth?: (text: string) => number;
  /** 溢出合并的角阈值，默认 12° */
  overflowGapDeg?: number;
}

export interface LabelOverflowGroup {
  startAngle: number;
  endAngle: number;
  count: number;
  midAngle: number;
}

export interface LabelLayoutResult {
  placed: LabelLayoutItem[];
  overflow: LabelOverflowGroup[];
}

/**
 * 标签布局：径向分层 + 角度区间贪心 + 冲突折叠为 `+N`。
 * 优先级：引物 30 > 用户特征 20 > 文件特征 10。
 */
export function layoutLabels(
  items: readonly LabelInput[],
  opts: LabelLayoutOptions,
): LabelLayoutResult {
  const laneGap = opts.laneGap ?? 18;
  const maxLanes = opts.maxLanes ?? 6;
  const overflowGapDeg = opts.overflowGapDeg ?? 12;

  const sorted = [...items].sort(
    (a, b) => b.priority - a.priority || a.angleDeg - b.angleDeg || a.id.localeCompare(b.id),
  );

  /** 每层已放置标签的 (角度, 所需间隙) */
  const lanes: Array<Array<{ angle: number; need: number }>> = Array.from(
    { length: maxLanes },
    () => [],
  );

  const placed: LabelLayoutItem[] = [];
  const failed: LabelInput[] = [];

  for (const item of sorted) {
    const width = opts.labelWidth?.(item.text) ?? item.text.length * 7;
    const angle = norm360(item.angleDeg);
    let done = false;
    for (let lane = 0; lane < maxLanes; lane += 1) {
      const r = opts.radius + lane * laneGap;
      const need =
        opts.minAngularGapDeg?.(lane) ?? ((width + 8) * 360) / (2 * Math.PI * Math.max(1, r));
      const conflict = lanes[lane].some((other) => {
        const diff = Math.abs(((other.angle - angle + 540) % 360) - 180);
        // 冲突判据：两者角距小于「各自所需间隙」的均值
        return diff < (need + other.need) / 2;
      });
      if (conflict) {
        continue;
      }
      const anchorPoint = polarToXY(opts.cx, opts.cy, opts.radius, angle);
      const labelPoint = polarToXY(opts.cx, opts.cy, r, angle);
      const onRight = labelPoint.x >= opts.cx;
      lanes[lane].push({ angle, need });
      placed.push({
        ...item,
        placed: true,
        lane,
        x: labelPoint.x + (onRight ? 4 : -4),
        y: labelPoint.y,
        leaderEndX: labelPoint.x,
        leaderEndY: labelPoint.y,
        anchorX: anchorPoint.x,
        anchorY: anchorPoint.y,
      });
      done = true;
      break;
    }
    if (!done) {
      failed.push(item);
    }
  }

  // 溢出分组：角度相邻（< overflowGapDeg）的合并为一个 +N 徽标
  const sortedFailed = [...failed].sort((a, b) => norm360(a.angleDeg) - norm360(b.angleDeg));
  const overflow: LabelOverflowGroup[] = [];
  for (const item of sortedFailed) {
    const angle = norm360(item.angleDeg);
    const last = overflow[overflow.length - 1];
    if (
      last !== undefined &&
      Math.abs(angle - last.endAngle) < overflowGapDeg &&
      // 处理 0/360 处相邻
      Math.abs(angle - last.endAngle) < 180
    ) {
      last.endAngle = angle;
      last.count += 1;
      last.midAngle = (last.startAngle + last.endAngle) / 2;
    } else {
      overflow.push({ startAngle: angle, endAngle: angle, count: 1, midAngle: angle });
    }
  }

  return { placed, overflow };
}

export interface SeqLayoutInput {
  containerWidth: number;
  viewportHeight: number;
  fontSizePx: number;
  seqLength: number;
  mode: SeqViewMode;
}

/** 序列视图布局（一次算好，滚动时不重算） */
export function computeSeqLayout(input: SeqLayoutInput): SeqLayout {
  const fontSizePx = Math.max(8, Math.min(32, input.fontSizePx));
  // 半像素对齐，避免长行累积错位
  const charWidth = Math.round(fontSizePx * MONO_RATIO * 2) / 2;
  const groupSize = 10;
  // 碱基连排：组与组之间不再留空隙（GenePad 式），perGroupW = groupSize * charWidth
  const groupGap = 0;
  // 左侧不再有行号列：gutterWidth 语义 = 纯原点 padding（固定 8px）
  const gutterWidth = 8;
  const availW = Math.max(0, input.containerWidth - gutterWidth - 8);
  const perGroupW = groupSize * charWidth + groupGap;
  // 放大不裁切：不再强钳 min 3 组——大字号时 floor 可能 =1，每行哪怕 10bp
  // 也要保证 contentWidth ≤ 视口（旧 min 3 会把 contentWidth 撑到视口外被横向裁掉）
  const groups = Math.max(1, Math.min(60, Math.floor(availW / Math.max(1, perGroupW))));
  const basesPerLine = input.mode === 'single' ? Math.max(1, input.seqLength) : groups * groupSize;
  const lineHeight = Math.round(fontSizePx * 1.55);
  const totalLines = Math.max(1, Math.ceil(input.seqLength / basesPerLine));
  // 精确内容宽：右端与每行最后一个碱基的右缘平齐（+2 留半像素余量）
  const contentWidth = Math.max(gutterWidth, gutterWidth + basesPerLine * charWidth + 2);
  return {
    charWidth,
    lineHeight,
    basesPerLine,
    groupSize,
    gutterWidth,
    contentWidth,
    totalLines,
    viewportHeight: input.viewportHeight,
  };
}

/** 缩放档位（V-09 要求 >= 6 档） */
export const FONT_SIZE_STEPS: readonly number[] = Object.freeze([8, 10, 12, 14, 16, 18, 20, 24, 28, 32]);

// ---------------------------------------------------------------------------
// 标签与泳道布局（环 / 线通用，纯函数，禁止依赖 DOM）
// ---------------------------------------------------------------------------

/** 两个矩形是否相交（相切边界视为不相交） */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** 按宽度测量结果做右侧截断，保证返回文本的测量宽度 <= maxWidth */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
): { text: string; truncated: boolean } {
  if (measure(text) <= maxWidth) {
    return { text, truncated: false };
  }
  const ellipsis = '…';
  const ellipsisWidth = measure(ellipsis);
  if (maxWidth <= ellipsisWidth) {
    return { text: '', truncated: true };
  }
  let out = text;
  while (out.length > 0 && measure(out) + ellipsisWidth > maxWidth) {
    out = out.slice(0, -1);
  }
  return { text: `${out}${ellipsis}`, truncated: true };
}

export interface RingLabelInput {
  id: string;
  text: string;
  /** 已含视图旋转的角度（度），0 = 12 点 */
  angleDeg: number;
  /** 数值越大越优先（引物 30 > 用户特征 20 > 文件特征 10） */
  priority: number;
}

export interface RingLabelPlaced extends RingLabelInput {
  side: 'left' | 'right';
  /** 弧上锚点 */
  anchor: Point;
  /** 引线拐点 */
  elbow: Point;
  /** 文本基线起点（右列左对齐 / 左列右对齐） */
  textX: number;
  textY: number;
  width: number;
  rect: Rect;
}

export interface RingLabelLayoutResult {
  placed: RingLabelPlaced[];
  overflow: { left: string[]; right: string[] };
}

export interface RingLabelLayoutOptions {
  cx: number;
  cy: number;
  /** 弧半径（标签在其外侧） */
  radius: number;
  width: number;
  height: number;
  /** 画布内边距，默认 8 */
  padding?: number;
  /** 单行文字高，默认 16 */
  rowHeight?: number;
  /** 同列相邻标签的最小中心距，默认 18 */
  minGap?: number;
  /** 最多放多少个标签，默认 40 */
  maxLabels?: number;
  measure?: (text: string) => number;
}

interface PendingRingLabel {
  input: RingLabelInput;
  anchor: Point;
  side: 'left' | 'right';
  width: number;
  y: number;
}

/**
 * 环形标签布局：按角度分左右两列 → 同列内按 y 排序 → 贪心强制错开（≥ minGap）
 * → 垂直方向整体回挤 → 真放不下才进 overflow。
 *
 * 保证：`placed` 里任意两个标签矩形不相交，且矩形都在画布内（不含 padding 外溢）。
 */
export function layoutRingLabels(
  items: readonly RingLabelInput[],
  opts: RingLabelLayoutOptions,
): RingLabelLayoutResult {
  const padding = opts.padding ?? 8;
  const rowHeight = opts.rowHeight ?? 16;
  const minGap = opts.minGap ?? 18;
  const maxLabels = opts.maxLabels ?? 40;
  const measure = opts.measure ?? ((text: string) => text.length * 7);

  const top = padding;
  const bottom = opts.height - padding;
  const colInner = 6;

  const candidates: PendingRingLabel[] = items.map((input) => {
    const angle = norm360(input.angleDeg);
    const rad = (angle * Math.PI) / 180;
    const anchor = polarToXY(opts.cx, opts.cy, opts.radius + 4, angle);
    const side: 'left' | 'right' = Math.cos(rad) >= 0 ? 'right' : 'left';
    return {
      input,
      anchor,
      side,
      width: Math.min(measure(input.text), Math.max(24, opts.width / 2 - padding - colInner)),
      y: anchor.y,
    };
  });

  const overflow: { left: string[]; right: string[] } = { left: [], right: [] };

  // 超出总量上限的，按优先级从低到高进 overflow
  const sorted = [...candidates].sort(
    (a, b) => b.input.priority - a.input.priority || a.anchor.y - b.anchor.y,
  );
  const kept = sorted.slice(0, maxLabels);
  for (const dropped of sorted.slice(maxLabels)) {
    overflow[dropped.side].push(dropped.input.id);
  }

  const placed: RingLabelPlaced[] = [];

  for (const side of ['right', 'left'] as const) {
    const column = kept.filter((item) => item.side === side).sort((a, b) => a.anchor.y - b.anchor.y);
    let list = column;
    const demoted: PendingRingLabel[] = [];

    // 贪心排布：从顶部往下，保证相邻中心距 >= minGap
    for (;;) {
      if (list.length === 0) {
        break;
      }
      const ys: number[] = [];
      let cursor = top;
      for (const item of list) {
        const y = Math.max(item.anchor.y, cursor);
        ys.push(y);
        cursor = y + minGap;
      }
      const last = ys[ys.length - 1];
      if (last <= bottom - rowHeight / 2) {
        list.forEach((item, index) => {
          item.y = ys[index];
        });
        break;
      }
      // 整体上移；仍然越顶则把最下面那个降级到 overflow
      const delta = last - (bottom - rowHeight / 2);
      if (ys[0] - delta >= top) {
        list.forEach((item, index) => {
          item.y = ys[index] - delta;
        });
        break;
      }
      const dropped = list[list.length - 1];
      demoted.push(dropped);
      list = list.slice(0, -1);
    }

    for (const item of demoted) {
      overflow[side].push(item.input.id);
    }

    for (const item of list) {
      const textX = side === 'right' ? opts.cx + opts.radius + 14 : opts.cx - opts.radius - 14;
      const clampedX =
        side === 'right'
          ? Math.min(textX, opts.width - padding - item.width)
          : Math.max(textX - item.width, padding);
      const rect: Rect = {
        x: clampedX,
        y: item.y - rowHeight / 2,
        w: item.width,
        h: rowHeight,
      };
      const elbow: Point = {
        x: side === 'right' ? rect.x - colInner : rect.x + rect.w + colInner,
        y: item.y,
      };
      placed.push({
        ...item.input,
        side,
        anchor: item.anchor,
        elbow,
        textX: side === 'right' ? rect.x : rect.x + rect.w,
        textY: item.y,
        width: item.width,
        rect,
      });
    }
  }

  // 左右两列在窄画布上仍可能相撞：撞了就降级，绝不允许视觉重叠
  const kept2: RingLabelPlaced[] = [];
  for (const label of placed) {
    const collides = kept2.some((other) => rectsIntersect(other.rect, label.rect));
    if (collides) {
      overflow[label.side].push(label.id);
      continue;
    }
    kept2.push(label);
  }

  return { placed: kept2, overflow };
}

export interface LinearLabelInput {
  id: string;
  text: string;
  /** 期望的文本左边界（已按比例算好） */
  x: number;
}

export interface LinearLabelPlaced extends LinearLabelInput {
  rect: Rect;
  textX: number;
  textY: number;
  truncated: boolean;
}

export interface LinearLabelOptions {
  width: number;
  /** 文本垂直中心 */
  top: number;
  padding?: number;
  rowHeight?: number;
  /** 相邻标签最小水平间隙 */
  gap?: number;
  measure?: (text: string) => number;
}

/**
 * 线形标签布局：从左到右贪心平移，保证任意两个标签矩形不相交；
 * 宽度不够时右侧截断加省略号（**不折叠成 +N**）。
 */
export function layoutLinearLabels(
  items: readonly LinearLabelInput[],
  opts: LinearLabelOptions,
): LinearLabelPlaced[] {
  const padding = opts.padding ?? 8;
  const rowHeight = opts.rowHeight ?? 14;
  const gap = opts.gap ?? 6;
  const measure = opts.measure ?? ((text: string) => text.length * 6.2);
  const right = opts.width - padding;

  const sorted = [...items].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
  const out: LinearLabelPlaced[] = [];
  let cursor = padding;

  for (const item of sorted) {
    const x = Math.min(Math.max(item.x, cursor), right - 24);
    const available = right - x;
    const truncated = truncateToWidth(item.text, available, measure);
    const width = Math.max(12, measure(truncated.text));
    out.push({
      id: item.id,
      text: item.text,
      x,
      textX: x,
      textY: opts.top,
      truncated: truncated.truncated,
      rect: { x, y: opts.top - rowHeight / 2, w: width, h: rowHeight },
    });
    cursor = x + width + gap;
  }
  return out;
}

export interface LinearFeatureInput {
  id: string;
  start: number;
  end: number;
}

/**
 * 把跨原点的特征区间拆成线性视图内的两段（末尾 + 开头）。
 *
 * 环状序列的特征可以 end > seqLength（例如 pCDFDuet aadA：3,465–472，
 * 内部表示为 3464..4253）。线性渲染若直接用 start/end，只会画出末尾一段，
 * 序列开头的 1–472 会整个丢失（用户反馈「标签只在末端有，开头没有」）。
 * 有 segments 时按分段展开；每个分段再按 seqLength 取模拆出环绕部分。
 */
export function splitFeatureSpans(
  feature: { start: number; end: number; segments?: readonly Range[] },
  seqLength: number,
): Array<{ start: number; end: number }> {
  const len = Math.max(1, seqLength);
  const source =
    feature.segments !== undefined && feature.segments.length > 0
      ? feature.segments
      : [{ start: feature.start, end: feature.end }];
  const out: Array<{ start: number; end: number }> = [];
  for (const seg of source) {
    const start = Math.max(0, Math.min(seg.start, len));
    const end = Math.max(0, Math.min(seg.end, len));
    if (end > start) {
      out.push({ start, end });
    }
    if (seg.end > len) {
      const wrapEnd = Math.min(len, seg.end - len);
      if (wrapEnd > 0) {
        out.push({ start: 0, end: wrapEnd });
      }
    }
  }
  return out;
}

export interface LinearFeatureBar<Item extends LinearFeatureInput> {
  item: Item;
  lane: number;
  x1: number;
  x2: number;
}

export interface LinearFeatureOptions<Item extends LinearFeatureInput = LinearFeatureInput> {
  /** 碱基 → 像素（含缩放/平移，由调用方提供） */
  xOf: (base: number) => number;
  /** 画布宽（用于裁剪） */
  width: number;
  padding?: number;
  /** 最小可见宽度，默认 3；也可按元素给（例如让条宽容得下特征名） */
  minWidth?: number | ((item: Item) => number);
  /** 最多几层泳道，默认 4 */
  maxLanes?: number;
  /** 同层相邻条最小间隙，默认 2 */
  gap?: number;
}

/**
 * 线形特征泳道：**只画与画布有交集的特征**（两侧可截断），重叠自动换道，
 * 4 层都放不下的计入 dropped（调用方决定画成灰带）。
 */
export function layoutLinearFeatures<Item extends LinearFeatureInput>(
  items: readonly Item[],
  opts: LinearFeatureOptions<Item>,
): { bars: Array<LinearFeatureBar<Item>>; dropped: number } {
  const padding = opts.padding ?? 0;
  const minWidthOption = opts.minWidth ?? 3;
  const maxLanes = opts.maxLanes ?? 4;
  const gap = opts.gap ?? 2;
  const left = padding;
  const right = opts.width - padding;

  const candidates = items
    .map((item) => {
      const x1 = Math.min(right, Math.max(left, opts.xOf(item.start)));
      const x2 = Math.min(right, Math.max(left, opts.xOf(item.end)));
      return { item, x1: Math.min(x1, x2), x2: Math.max(x1, x2) };
    })
    .filter((entry) => entry.x2 > left && entry.x1 < right)
    .sort((a, b) => a.x1 - b.x1 || a.item.id.localeCompare(b.item.id));

  const laneEnds: number[] = new Array(maxLanes).fill(Number.NEGATIVE_INFINITY);
  const bars: Array<LinearFeatureBar<Item>> = [];
  let dropped = 0;

  for (const entry of candidates) {
    const x1 = entry.x1;
    const minWidth =
      typeof minWidthOption === 'function' ? minWidthOption(entry.item) : minWidthOption;
    const x2 = Math.max(entry.x1 + minWidth, entry.x2);
    let lane = -1;
    for (let i = 0; i < maxLanes; i += 1) {
      if (x1 >= laneEnds[i] + gap) {
        lane = i;
        break;
      }
    }
    if (lane < 0) {
      dropped += 1;
      continue;
    }
    laneEnds[lane] = Math.min(right, x2);
    bars.push({ item: entry.item, lane, x1, x2: Math.min(right, x2) });
  }

  return { bars, dropped };
}

export interface WindowScaleOptions {
  /** 可见窗口首个碱基（0-based） */
  windowStart: number;
  /** 可见窗口覆盖的碱基数（= 可见行数 × 每行碱基数） */
  windowBases: number;
  /** 轨道可用宽度（px） */
  width: number;
  /** 左内边距，默认 16 */
  padding?: number;
}

/**
 * 「可见窗口 → 轨道像素」的线性映射（序列页三条轨道共用）。
 *
 * 为什么不是「行内列号」映射：轨道是**一屏序列的概览条**，不是某一行 30 个碱基的坐标。
 * 用行内映射时，任何长度超过一行的特征都会被推到画布外、再被裁剪成满宽（P0 bug）。
 */
export function windowXOf(opts: WindowScaleOptions): (base: number) => number {
  const padding = opts.padding ?? 16;
  const bases = Math.max(1, opts.windowBases);
  const width = Math.max(1, opts.width);
  return (base: number) => padding + ((base - opts.windowStart) / bases) * width;
}

// ---------------------------------------------------------------------------
// 序列行内酶切标签布局（Benchling 风格：标签画在位点正上方，逐行对齐）
// ---------------------------------------------------------------------------

export interface InlineEnzymeLabelInput {
  /** 位点（0-based），同一位点多个酶时聚合后的名字列表 */
  base: number;
  names: readonly string[];
}

export interface InlineEnzymeLabel {
  base: number;
  names: readonly string[];
  /** 内容区相对 x（不含行首坐标列） */
  x: number;
  /** 标签文本宽度（不含位点刻度） */
  w: number;
  /** false = 该位点只画刻度不画文字（避让前一个标签） */
  showText: boolean;
}

/**
 * 行内酶切标签布局：按 x 排序后贪心放置，相邻标签文本之间至少 `minGap` px；
 * 超出 `maxLabels` 的位点只保留刻度。纯函数，禁止依赖 DOM。
 * maxLabels 默认 12：密集区（MCS）在宽度允许时尽量多显示酶名，不再一到 6 个就只剩刻度。
 */
export function layoutInlineEnzymeLabels(
  input: readonly InlineEnzymeLabelInput[],
  xOf: (base: number) => number,
  measure: (text: string) => number,
  maxWidth: number,
  options?: { minGap?: number; maxLabels?: number },
): InlineEnzymeLabel[] {
  const minGap = options?.minGap ?? 6;
  const maxLabels = options?.maxLabels ?? 12;
  const sorted = [...input].sort((a, b) => a.base - b.base);
  const out: InlineEnzymeLabel[] = [];
  let nextFreeX = 0;
  let placed = 0;
  for (const item of sorted) {
    const x = xOf(item.base);
    const name = item.names.join('/');
    const w = measure(name);
    const showText =
      placed < maxLabels && x >= nextFreeX && x + Math.min(w, maxWidth - x) <= maxWidth;
    if (showText) {
      placed += 1;
      nextFreeX = x + w + minGap;
    }
    out.push({ base: item.base, names: item.names, x, w, showText });
  }
  return out;
}

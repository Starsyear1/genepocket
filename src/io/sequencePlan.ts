/**
 * 序列导出布局计划（PDF / PPT 共用）。
 *
 * 坐标统一为「左上原点、y 向下」的 pt 坐标；所有尺寸都以一个碱基宽度 baseW 为基准，
 * 配色与图元沿用 GenePocket 序列页：白底、品牌蓝页眉、红色酶名、浅蓝甲基化、
 * 注释条 5' 平头 / 3' 箭头、氨基酸分类色 chip。
 *
 * 图元只有 text / rect / line / path 四种，PDF 与 PPT 渲染器各自实现，
 * 保证「导出的 PDF 与 PPT 内容完全一致」。
 */
import { splitFeatureSpans } from '../core/geometry';
import { orfLabel, type Orf } from '../core/orfs';
import { getLanguage } from '../i18n';
import type { Feature, PaintSpan, Primer } from '../types';
import { GP, gpAaColor, gpFeatureColor } from '../ui/gp/gp';
import type { SequenceExportModel } from './sequenceExportModel';

// ---------------------------------------------------------------------------
// 图元
// ---------------------------------------------------------------------------

export interface SeqPlanText {
  kind: 'text';
  /** 文本左边缘（anchor 为 start 时）；anchor 为 middle/end 时为对应锚点 */
  x: number;
  /** 基线 y */
  y: number;
  text: string;
  /** 字号（pt） */
  size: number;
  color: string;
  font: 'mono' | 'sans';
  /** 水平对齐锚点（默认 start，图谱 PPT 用） */
  anchor?: 'start' | 'middle' | 'end';
  /** 绕锚点顺时针旋转角度（度，图谱 PPT 用） */
  rotate?: number;
  /** 文本不透明度（默认 1，图谱 PPT 用） */
  opacity?: number;
  /** y 是文本垂直中心（对应 SVG dominant-baseline=middle），而非基线（图谱 PPT 用） */
  middle?: boolean;
  /** 粗体（图谱标注 / 引物名多为 600 及以上，图谱 PPT 用） */
  bold?: boolean;
  /** 文字描边颜色（SVG 白色描边压边，图谱 PPT 用） */
  textStroke?: string;
  /** 文字描边宽度（与 size 同单位，图谱 PPT 用） */
  textStrokeWidth?: number;
}

export interface SeqPlanRect {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
}

export interface SeqPlanLine {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  opacity?: number;
}

export interface SeqPlanPath {
  kind: 'path';
  /** 绝对坐标折线；closed=false 时按折线描边 */
  points: Array<[number, number]>;
  closed: boolean;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  /** 线端形状（图谱 PPT 用） */
  cap?: 'round' | 'butt';
  /** 虚线（图谱 PPT 用） */
  dash?: string;
}

export type SeqPlanItem = SeqPlanText | SeqPlanRect | SeqPlanLine | SeqPlanPath;

export interface SeqPlanPage {
  /** 1-based */
  index: number;
  total: number;
  /** 本页覆盖的序列范围（1-based 含） */
  from: number;
  to: number;
  items: SeqPlanItem[];
}

export interface SeqPlan {
  pageW: number;
  pageH: number;
  pages: SeqPlanPage[];
  title: string;
}

export interface SeqPlanOptions {
  pageW: number;
  pageH: number;
  marginX: number;
  /** 一个碱基的宽度（pt） */
  baseW: number;
  /** 等宽字体每字符宽度 / 字号（Inconsolata 0.5，Courier New 0.6） */
  monoAdvance: number;
  /** 第 1 页首块 top（不含块前酶名行） */
  firstTop: number;
  /** 第 2 页起首块 top */
  pageTop: number;
  /** 内容底部限制（pt） */
  bottomLimit: number;
  /** 页脚基线 */
  footerY: number;
  titleSize: number;
  headerSize: number;
  /** 页眉形式：page = 文档分页，slide = 幻灯片分页 */
  mode: 'page' | 'slide';
}

// ---------------------------------------------------------------------------
// 版式比例（全部以碱基字号 monoSize 为单位，与序列页 SeqLine 的层高一致）
//
// 序列页 8 层顺序（自上而下）：
//   刻度尺 → 正向引物 → 正链 → 反链 → 反向引物 → 酶切标注 → 注释条 → ORF → 翻译
// 导出的每一块按同一顺序绘制，字号按 baseW 等比换算，页面尺寸固定、与手机视图无关。
// ---------------------------------------------------------------------------

/** 分子 / 分母 = 序列页 12px 字号下的层高比例 */
const K = {
  rulerH: 28 / 12,
  strandH: 22 / 12,
  /** 刻度数字基线（数字 9px、行高 11px，位于 28px 刻度带顶部） */
  rulerNumBaseline: 8.8 / 28,
  /** 横线位置（序列页 top: 20，带高 28） */
  rulerLine: 20 / 28,
  /** 长刻 11px 居中于横线 → ±5.5/28；短刻 6px → ±3/28 */
  tickTall: 5.5 / 28,
  tickShort: 3 / 28,
  /** 引物泳道（正链上 / 反链下各一条） */
  primerLane: 0.85,
  primerBar: 6 / 12,
  /** 酶切行：▲ + 一行酶名 */
  enzRow: 1.76,
  enzTri: 0.6,
  /** 注释条：泳道 16px、条高 12px、上下各留 2px */
  featureLane: 16 / 12,
  featureBar: 12 / 12,
  featurePad: 2 / 12,
  /** ORF：泳道 14px、条高 10px */
  orfLane: 14 / 12,
  orfBar: 10 / 12,
  orfPad: 1 / 12,
  /** 翻译行 22px、chip 高 18px 居中 */
  aaRow: 22 / 12,
  aaChip: 18 / 12,
  /** 块底细分隔线 + 留白 */
  blockTail: 0.7,
  tickW: 0.72,
} as const;

// 配色与序列页保持一致（GP = GenePocket 浅色调色板）
const BLACK = GP.text;
const SUBTLE = GP.sub;
const TICK_COLOR = GP.tick;
const NUMBER_COLOR = GP.sub;
const ENZYME_COLOR = GP.red;
const ACCENT = GP.blue;
// 甲基化：与序列页 SeqBase 的浅蓝底 + 深蓝字一致
const METHYL_BG = '#D5E6FF';
const METHYL_FG = '#0B4FA8';

const MONO = /^[\x20-\x7E]*$/;

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function isMono(text: string): boolean {
  return MONO.test(text);
}

function shade(hex: string, factor: number): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value;
  const num = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) {
    return '#888888';
  }
  const r = Math.round(((num >> 16) & 0xff) * factor);
  const g = Math.round(((num >> 8) & 0xff) * factor);
  const b = Math.round((num & 0xff) * factor);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function stamp(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} ${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function displayBase(original: string, mode: 'upper' | 'lower' | 'original'): string {
  if (mode === 'upper') {
    return original.toUpperCase();
  }
  if (mode === 'lower') {
    return original.toLowerCase();
  }
  return original;
}

function complementBase(base: string): string {
  const mapped = complementBaseUpper(base);
  return base === base.toUpperCase() ? mapped : mapped.toLowerCase();
}

function complementBaseUpper(base: string): string {
  switch (base.toUpperCase()) {
    case 'A':
      return 'T';
    case 'T':
      return 'A';
    case 'G':
      return 'C';
    case 'C':
      return 'G';
    case 'U':
      return 'A';
    case 'R':
      return 'Y';
    case 'Y':
      return 'R';
    case 'K':
      return 'M';
    case 'M':
      return 'K';
    case 'B':
      return 'V';
    case 'V':
      return 'B';
    case 'D':
      return 'H';
    case 'H':
      return 'D';
    default:
      return 'N';
  }
}

function textWidth(text: string, size: number, font: 'mono' | 'sans', monoAdvance: number): number {
  if (font === 'mono') {
    return text.length * size * monoAdvance;
  }
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0x2e80) {
      width += size;
    } else if (code >= 0x20 && code < 0x7f) {
      width += size * 0.56;
    } else {
      width += size * 0.62;
    }
  }
  return width;
}

/** 超出宽度时用省略号截断；窄到放不下任何字符时返回空串 */
function fitLabel(text: string, maxWidth: number, size: number, monoAdvance: number): string {
  const font = isMono(text) ? 'mono' : 'sans';
  if (textWidth(text, size, font, monoAdvance) <= maxWidth) {
    return text;
  }
  if (maxWidth < size * 1.6) {
    return '';
  }
  let out = text;
  while (out.length > 1 && textWidth(`${out}…`, size, font, monoAdvance) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

// ---------------------------------------------------------------------------
// 注释条（GenePocket 风格：5' 平头 / 3' 箭头；跨块直接裁平）
// ---------------------------------------------------------------------------

interface BarSpec {
  key: string;
  name: string;
  /** 分轨类型：引物单独占正/反引物泳道，注释与 ORF 各自分泳道 */
  kind: 'feature' | 'primer' | 'orf';
  /** 序列坐标（end 已归一到 > start） */
  start: number;
  end: number;
  strand: 1 | -1 | 0;
  fill: string;
  stroke: string;
  lane: number;
  segments: Array<{ start: number; end: number; five: boolean; three: boolean }>;
}

function featureBars(features: readonly Feature[], seqLength: number): BarSpec[] {
  const bars: BarSpec[] = [];
  for (const feature of features) {
    const spans = splitFeatureSpans(feature, seqLength);
    if (spans.length === 0) {
      continue;
    }
    const wrapped = (feature.end - feature.start + seqLength) % seqLength;
    const spanLen = wrapped === 0 ? seqLength : wrapped;
    const normEnd = ((feature.end % seqLength) + seqLength) % seqLength;
    const strand: 1 | -1 | 0 = feature.strand === -1 ? -1 : feature.strand === 1 ? 1 : 0;
    const fiveBase = strand === -1 ? normEnd : feature.start;
    const threeBase = strand === -1 ? feature.start : normEnd;
    const fill = feature.color ?? gpFeatureColor(feature.type, strand);
    bars.push({
      key: feature.id,
      name: feature.name,
      kind: 'feature',
      start: feature.start,
      end: feature.start + spanLen,
      strand,
      fill,
      stroke: shade(fill, 0.72),
      lane: 0,
      segments: spans.map((span) => ({
        start: span.start,
        end: span.end,
        five: fiveBase >= span.start && fiveBase < span.end,
        three: threeBase > span.start && threeBase <= span.end,
      })),
    });
  }
  return bars;
}

function primerBars(primers: readonly Primer[]): BarSpec[] {
  return primers
    .filter((primer) => primer.bindEnd > primer.bindStart)
    .map((primer) => {
      const fill = primer.color || GP.greenBar;
      return {
        key: primer.id,
        name: primer.name,
        kind: 'primer',
        start: primer.bindStart,
        end: primer.bindEnd,
        strand: primer.strand,
        fill,
        stroke: shade(fill, 0.66),
        lane: 0,
        segments: [
          {
            start: primer.bindStart,
            end: primer.bindEnd,
            five: true,
            three: true,
          },
        ],
      };
    });
}

function orfBars(orfs: readonly Orf[]): BarSpec[] {
  return orfs
    .filter((orf) => orf.end > orf.start)
    .map((orf, index) => ({
      key: `orf-${index}`,
      name: orfLabel(orf),
      kind: 'orf',
      start: orf.start,
      end: orf.end,
      strand: orf.strand,
      fill: GP.blueBar,
      stroke: shade(GP.blueBar, 0.72),
      lane: 0,
      segments: [{ start: orf.start, end: orf.end, five: true, three: true }],
    }));
}

/** 全局泳道分配：同一泳道内区间不重叠，跨块时注释条保持同一泳道 */
function assignLanes(bars: BarSpec[]): void {
  const lanes: Array<Array<[number, number]>> = [];
  for (const bar of bars) {
    let lane = 0;
    for (;;) {
      if (lane >= lanes.length) {
        lanes.push([]);
      }
      const conflicts = lanes[lane].some(([from, to]) => bar.start < to && from < bar.end);
      if (!conflicts) {
        lanes[lane].push([bar.start, bar.end]);
        break;
      }
      lane += 1;
    }
    bar.lane = Math.min(lane, 7);
  }
}

/**
 * 注释条多边形（顺时针，从左上开始）。
 * 与序列页一致：5' 端平头、3' 端尖箭头；跨块续接处直接裁平。
 */
function barPolygon(
  bar: BarSpec,
  seg: { five: boolean; three: boolean },
  x0: number,
  x1: number,
  t: number,
  b: number,
  tipMax: number,
): Array<[number, number]> | null {
  const width = x1 - x0;
  if (width <= 1.2) {
    return null;
  }
  const flat: Array<[number, number]> = [
    [x0, t],
    [x1, t],
    [x1, b],
    [x0, b],
  ];
  if (bar.strand === 0 || !seg.three) {
    return flat;
  }
  const mid = (t + b) / 2;
  const tip = Math.min(tipMax, width * 0.45);
  if (bar.strand === 1) {
    // 3' 在右：左平头、右尖箭头
    return [
      [x0, t],
      [x1 - tip, t],
      [x1, mid],
      [x1 - tip, b],
      [x0, b],
    ];
  }
  // 3' 在左：左尖箭头、右平头
  return [
    [x0 + tip, t],
    [x1, t],
    [x1, b],
    [x0 + tip, b],
    [x0, mid],
  ];
}

// ---------------------------------------------------------------------------
// 酶名行布局
// ---------------------------------------------------------------------------

interface EnzymePlacement {
  text: string;
  x: number;
  row: number;
  cutX: number;
}

function layoutEnzymes(
  enzymes: SequenceExportModel['enzymes'],
  blockStart: number,
  blockEnd: number,
  marginX: number,
  baseW: number,
  contentW: number,
  monoSize: number,
  monoAdvance: number,
): EnzymePlacement[] {
  const inBlock = enzymes.filter((site) => site.base >= blockStart && site.base < blockEnd);
  const rowsRight: number[] = [];
  const out: EnzymePlacement[] = [];
  for (const site of inBlock) {
    const cutX = marginX + (site.base - blockStart) * baseW;
    const font = isMono(site.name) ? 'mono' : 'sans';
    const width = textWidth(site.name, monoSize, font, monoAdvance);
    const x = Math.max(marginX, Math.min(cutX - 2.5, marginX + contentW - width));
    let row = 0;
    for (;;) {
      const right = rowsRight[row];
      if (right === undefined || right + 2 <= x) {
        rowsRight[row] = x + width;
        break;
      }
      row += 1;
    }
    out.push({ text: site.name, x, row, cutX });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

interface BlockInfo {
  start: number;
  end: number;
  /** 本块注释条泳道数 / ORF 泳道数 */
  featureLanes: number;
  orfLanes: number;
  /** 本块是否有正向 / 反向引物 */
  primerFwd: boolean;
  primerRev: boolean;
  aa: boolean;
  enzymes: EnzymePlacement[];
  enzRows: number;
  contentH: number;
}

const BLOCK_BP = 107;

export function buildSequencePlan(
  model: SequenceExportModel,
  options: SeqPlanOptions,
): SeqPlan {
  const { doc } = model;
  const len = doc.sequence.length;
  const { pageW, marginX, baseW, monoAdvance } = options;
  const contentW = Math.min(BLOCK_BP, len) * baseW;
  const monoSize = baseW / monoAdvance;
  const enzymeSize = monoSize;
  const title = `${doc.name.replace(/\.(fasta|fa|gb|gbk|genbank|txt)$/i, '')} (${len} bp)`;
  const date = stamp();

  const featureList = model.showFeatures ? featureBars(model.features, len) : [];
  const primerList = primerBars(model.primers);
  const orfList = orfBars(model.orfs);
  assignLanes(featureList);
  assignLanes(orfList);
  const bars = [...featureList, ...primerList, ...orfList];

  const blocks: BlockInfo[] = [];
  for (let start = 0; start < len; start += BLOCK_BP) {
    const end = Math.min(len, start + BLOCK_BP);
    const overlaps = (bar: BarSpec): boolean =>
      bar.segments.some((seg) => seg.start < end && seg.end > start);
    const featureLanes = featureList.reduce(
      (max, bar) => (overlaps(bar) ? Math.max(max, bar.lane + 1) : max),
      0,
    );
    const orfLanes = orfList.reduce(
      (max, bar) => (overlaps(bar) ? Math.max(max, bar.lane + 1) : max),
      0,
    );
    const primerFwd = primerList.some((bar) => bar.strand === 1 && overlaps(bar));
    const primerRev = primerList.some((bar) => bar.strand === -1 && overlaps(bar));
    let hasAa = false;
    if (model.showTranslation) {
      for (const key of model.codonAa.keys()) {
        // 密码子与块有交集即需要翻译行（跨块密码子会在块尾 / 下块头显示残段）
        if (key < end && key + 3 > start) {
          hasAa = true;
          break;
        }
      }
    }
    const enzymes = model.showEnzymes
      ? layoutEnzymes(
          model.enzymes,
          start,
          end,
          marginX,
          baseW,
          contentW,
          enzymeSize,
          monoAdvance,
        )
      : [];
    const enzRows = enzymes.reduce((max, item) => Math.max(max, item.row + 1), 0);
    // 层高按序列页比例；顺序：刻度 → 正引物 → 正链 → 反链 → 反引物 → 酶 → 注释 → ORF → AA
    const fs = monoSize;
    const contentH =
      (model.showRuler ? K.rulerH * fs : 0) +
      (primerFwd ? K.primerLane * fs : 0) +
      2 * K.strandH * fs +
      (primerRev ? K.primerLane * fs : 0) +
      enzRows * K.enzRow * fs +
      featureLanes * K.featureLane * fs +
      orfLanes * K.orfLane * fs +
      (hasAa ? K.aaRow * fs : 0) +
      K.blockTail * fs;
    blocks.push({
      start,
      end,
      featureLanes,
      orfLanes,
      primerFwd,
      primerRev,
      aa: hasAa,
      enzymes,
      enzRows,
      contentH,
    });
  }

  // 分页
  const pages: Array<{ blocks: BlockInfo[]; top: number; bottom: number }> = [];
  for (const block of blocks) {
    let page = pages[pages.length - 1];
    if (page === undefined) {
      page = { blocks: [], top: options.firstTop, bottom: options.firstTop };
      pages.push(page);
    } else if (page.bottom + block.contentH > options.bottomLimit + 0.01) {
      page = { blocks: [], top: options.pageTop, bottom: options.pageTop };
      pages.push(page);
    }
    page.blocks.push(block);
    page.bottom += block.contentH;
  }

  const planPages: SeqPlanPage[] = pages.map((page, pageIndex) => {
    const items: SeqPlanItem[] = [];
    const from = page.blocks[0].start + 1;
    const to = page.blocks[page.blocks.length - 1].end;
    const isFirst = pageIndex === 0;
    const headerSize = options.headerSize;

    // 页眉：左侧品牌蓝竖条 + 左对齐标题，元信息一行，下方细分隔线（GenePocket 风格）
    const leftText = (text: string, x: number, y: number, size: number, color: string): void => {
      items.push({
        kind: 'text',
        x,
        y,
        text,
        size,
        color,
        font: isMono(text) ? 'mono' : 'sans',
      });
    };
    const accent = (x: number, y: number, h: number, w: number): void => {
      items.push({ kind: 'rect', x, y, w, h, fill: ACCENT, fillOpacity: 1 });
    };
    const rule = (y: number): void => {
      items.push({
        kind: 'line',
        x1: marginX,
        y1: y,
        x2: pageW - marginX,
        y2: y,
        color: GP.border,
        width: 0.7,
      });
    };
    const rightText = (text: string, y: number): void => {
      const width = textWidth(text, headerSize, 'sans', monoAdvance);
      items.push({
        kind: 'text',
        x: pageW - marginX - width,
        y,
        text,
        size: headerSize,
        color: SUBTLE,
        font: 'sans',
      });
    };
    const topologyLabel = doc.topology === 'circular'
      ? (getLanguage() === 'en' ? 'Circular' : '环形')
      : (getLanguage() === 'en' ? 'Linear' : '线性');
    const meta = `${topologyLabel} · ${groupThousands(doc.sequence.length)} bp · ${groupThousands(from)}–${groupThousands(to)} bp`;

    if (options.mode === 'page') {
      if (isFirst) {
        accent(marginX, 37.5, 15.5, 3.2);
        leftText(title, marginX + 9, 50, options.titleSize, BLACK);
        rightText(date, 44);
        leftText(meta, marginX, 67, headerSize, SUBTLE);
        rule(73);
      } else {
        accent(marginX, 30.5, 10.5, 2.6);
        leftText(`${title} · ${from}–${to} bp`, marginX + 8, 39, headerSize * 1.12, BLACK);
        rightText(date, 39);
        rule(49);
      }
    } else if (isFirst) {
      accent(marginX, 37.5, 16.5, 3.6);
      leftText(title, marginX + 10, 50, options.titleSize, BLACK);
      rightText(date, 44);
      leftText(meta, marginX, 69, headerSize, SUBTLE);
      rule(77);
    } else {
      accent(marginX, 30.5, 11, 2.8);
      leftText(`${title} · ${from}–${to} bp`, marginX + 8, 39, headerSize * 1.12, BLACK);
      rightText(date, 39);
      rule(51);
    }

    // 页脚：细分隔线 + 左品牌 / 右页码
    items.push({
      kind: 'line',
      x1: marginX,
      y1: options.footerY - 10,
      x2: pageW - marginX,
      y2: options.footerY - 10,
      color: GP.border,
      width: 0.7,
    });
    items.push({
      kind: 'text',
      x: marginX,
      y: options.footerY,
      text: `GenePocket · ${doc.name}`,
      size: headerSize,
      color: SUBTLE,
      font: 'sans',
    });
    const pageLabel = `${pageIndex + 1} / ${pages.length}`;
    const pageLabelWidth = textWidth(pageLabel, headerSize, 'sans', monoAdvance);
    items.push({
      kind: 'text',
      x: pageW - marginX - pageLabelWidth,
      y: options.footerY,
      text: pageLabel,
      size: headerSize,
      color: SUBTLE,
      font: 'sans',
    });

    let y = page.top;
    for (const block of page.blocks) {
      drawBlock(items, model, block, y, options, bars);
      y += block.contentH;
    }

    return { index: pageIndex + 1, total: pages.length, from, to, items };
  });

  return { pageW, pageH: options.pageH, pages: planPages, title };
}

// ---------------------------------------------------------------------------
// 单块绘制
// ---------------------------------------------------------------------------

function drawBlock(
  items: SeqPlanItem[],
  model: SequenceExportModel,
  block: BlockInfo,
  blockTop: number,
  options: SeqPlanOptions,
  bars: readonly BarSpec[],
): void {
  const { doc } = model;
  const seq = doc.sequence;
  const { marginX, baseW, monoAdvance } = options;
  const fs = baseW / monoAdvance;
  const monoSize = fs;
  const labelSize = fs * 0.78;
  const rulerSize = fs * 0.75;
  const limit = Math.min(block.end, seq.length);
  const columns = limit - block.start;
  const colX = (base: number): number => marginX + (base - block.start) * baseW;
  const contentRight = marginX + columns * baseW;

  // ---- 纵向分层：刻度 → 正引物 → 正链 → 反链 → 反引物 → 酶 → 注释 → ORF → AA ----
  let cursor = blockTop;
  const rulerTop = cursor;
  if (model.showRuler) {
    cursor += K.rulerH * fs;
  }
  const fwdPrimerTop = cursor;
  if (block.primerFwd) {
    cursor += K.primerLane * fs;
  }
  const fwdTop = cursor;
  cursor += K.strandH * fs;
  const revTop = cursor;
  cursor += K.strandH * fs;
  const revPrimerTop = cursor;
  if (block.primerRev) {
    cursor += K.primerLane * fs;
  }
  const enzTop = cursor;
  cursor += block.enzRows * K.enzRow * fs;
  const featureTop = cursor;
  cursor += block.featureLanes * K.featureLane * fs;
  const orfTop = cursor;
  cursor += block.orfLanes * K.orfLane * fs;
  const aaTop = cursor;

  const fwdBaseline = fwdTop + K.strandH * fs * 0.7;
  const revBaseline = revTop + K.strandH * fs * 0.7;
  const cellH = fs * 1.1;
  const fwdBgTop = fwdTop + (K.strandH * fs - cellH) / 2;
  const revBgTop = revTop + (K.strandH * fs - cellH) / 2;

  // ---- 着色 / 甲基化背景 ----
  const topBg: Array<string | null> = new Array(columns).fill(null);
  const bottomBg: Array<string | null> = new Array(columns).fill(null);
  const applyPaint = (target: Array<string | null>, span: PaintSpan): void => {
    const pieces: Array<[number, number]> =
      span.end > seq.length
        ? [
            [span.start, seq.length],
            [0, span.end - seq.length],
          ]
        : [[span.start, span.end]];
    for (const [from, to] of pieces) {
      for (let base = Math.max(from, block.start); base < Math.min(to, limit); base += 1) {
        target[base - block.start] = span.color;
      }
    }
  };
  for (const paint of model.paints) {
    applyPaint(paint.strand === -1 ? bottomBg : topBg, paint);
  }
  if (model.showMethylation) {
    for (const base of model.methylTop) {
      if (base >= block.start && base < limit) {
        topBg[base - block.start] = METHYL_BG;
      }
    }
    for (const base of model.methylBottom) {
      if (base >= block.start && base < limit) {
        bottomBg[base - block.start] = METHYL_BG;
      }
    }
  }
  const pushBgRuns = (bg: Array<string | null>, top: number): void => {
    let index = 0;
    while (index < bg.length) {
      const color = bg[index];
      if (color === null) {
        index += 1;
        continue;
      }
      let end = index + 1;
      while (end < bg.length && bg[end] === color) {
        end += 1;
      }
      items.push({
        kind: 'rect',
        x: colX(block.start + index),
        y: top,
        w: (end - index) * baseW,
        h: cellH,
        fill: color,
        fillOpacity: color === METHYL_BG ? 1 : 0.5,
      });
      index = end;
    }
  };
  pushBgRuns(topBg, fwdBgTop);
  pushBgRuns(bottomBg, revBgTop);

  // ---- 碱基文本（同色合并成文本段） ----
  const rows: Array<{ baseline: number; methyl: ReadonlySet<number> | null; reverse: boolean }> = [
    { baseline: fwdBaseline, methyl: model.showMethylation ? model.methylTop : null, reverse: false },
    {
      baseline: revBaseline,
      methyl: model.showMethylation ? model.methylBottom : null,
      reverse: true,
    },
  ];
  for (const row of rows) {
    let index = 0;
    while (index < columns) {
      const firstMethyl = row.methyl?.has(block.start + index) === true;
      let end = index + 1;
      while (end < columns) {
        const methyl = row.methyl?.has(block.start + end) === true;
        if (methyl !== firstMethyl) {
          break;
        }
        end += 1;
      }
      let text = '';
      for (let offset = index; offset < end; offset += 1) {
        const base = seq[block.start + offset];
        text += row.reverse
          ? displayBase(complementBase(base), model.baseCase)
          : displayBase(base, model.baseCase);
      }
      items.push({
        kind: 'text',
        x: colX(block.start + index),
        y: row.baseline,
        text,
        size: monoSize,
        color: firstMethyl ? METHYL_FG : BLACK,
        font: 'mono',
      });
      index = end;
    }
  }

  // ---- 引物：正向在正链上方、反向在反链下方（绿色梯形 + 斜边延伸线 + 名字） ----
  const barH = K.primerBar * fs;
  const primerLaneH = K.primerLane * fs;
  for (const bar of bars) {
    if (bar.kind !== 'primer') {
      continue;
    }
    const forward = bar.strand !== -1;
    if (forward ? !block.primerFwd : !block.primerRev) {
      continue;
    }
    const from = Math.max(bar.start, block.start);
    const to = Math.min(bar.end, limit);
    if (to <= from) {
      continue;
    }
    const x0 = colX(from);
    const width = Math.max(10, colX(to) - x0);
    const head = Math.min((5 / 12) * fs, Math.max((3 / 12) * fs, width * 0.4));
    const laneTop = forward ? fwdPrimerTop : revPrimerTop;
    const barTop = forward ? laneTop + primerLaneH - barH : laneTop;
    const points: Array<[number, number]> = forward
      ? [
          [x0, barTop + barH],
          [x0, barTop],
          [x0 + width - head, barTop],
          [x0 + width, barTop + barH],
        ]
      : [
          [x0, barTop],
          [x0 + width, barTop],
          [x0 + width, barTop + barH],
          [x0 + head, barTop + barH],
        ];
    items.push({
      kind: 'path',
      points,
      closed: true,
      fill: bar.fill,
      fillOpacity: 0.42,
    });
    // 斜边延伸细线（与序列页方向一致：正向伸向左上，反向伸向右下）
    const norm = Math.hypot(head, barH) || 1;
    const ux = head / norm;
    const uy = barH / norm;
    const ext = (7 / 12) * fs;
    const into = (1.5 / 12) * fs;
    const tail: Array<[number, number]> = forward
      ? [
          [x0 + width - ux * into, barTop + barH - uy * into],
          [x0 + width - head - ux * ext, barTop - uy * ext],
        ]
      : [
          [x0 + ux * into, barTop + uy * into],
          [x0 + head + ux * ext, barTop + barH + uy * ext],
        ];
    items.push({
      kind: 'path',
      points: tail,
      closed: false,
      stroke: bar.fill,
      strokeWidth: fs * 0.1,
    });
    items.push({
      kind: 'text',
      x: forward ? x0 : x0 + Math.min(12, Math.max(0, width - 8)),
      y: forward ? laneTop + fs * 0.62 : laneTop + primerLaneH - fs * 0.08,
      text: bar.name,
      size: fs * 0.7,
      color: shade(bar.fill, 0.55),
      font: isMono(bar.name) ? 'mono' : 'sans',
    });
  }

  // ---- 酶切标注：红色 ▲ + 下方红色酶名（同列多酶分行堆叠） ----
  for (const item of block.enzymes) {
    const rowTop = enzTop + item.row * K.enzRow * fs;
    const triH = K.enzTri * fs;
    const half = fs * 0.34;
    const cx = item.x + fs * 0.3;
    items.push({
      kind: 'path',
      points: [
        [cx, rowTop],
        [cx - half, rowTop + triH],
        [cx + half, rowTop + triH],
      ],
      closed: true,
      fill: ENZYME_COLOR,
      fillOpacity: 1,
    });
    items.push({
      kind: 'text',
      x: item.x,
      y: rowTop + triH + fs * 0.9,
      text: item.text,
      size: fs,
      color: ENZYME_COLOR,
      font: isMono(item.text) ? 'mono' : 'sans',
    });
  }

  // ---- 注释条（多泳道） ----
  for (const bar of bars) {
    if (bar.kind !== 'feature') {
      continue;
    }
    const seqLen = seq.length;
    const fiveBase = bar.strand === -1 ? bar.end : bar.start;
    const threeBase = bar.strand === -1 ? bar.start : bar.end;
    const normFive = ((fiveBase % seqLen) + seqLen) % seqLen;
    const normThree = ((threeBase % seqLen) + seqLen) % seqLen;
    const fullCircle = bar.end - bar.start >= seqLen;
    for (const seg of bar.segments) {
      const from = Math.max(seg.start, block.start);
      const to = Math.min(seg.end, limit);
      if (to <= from) {
        continue;
      }
      const x0 = colX(from);
      const x1 = colX(to);
      const laneTop = featureTop + bar.lane * K.featureLane * fs;
      const top = laneTop + K.featurePad * fs;
      const bottom = top + K.featureBar * fs;
      // 端点标记按「当前块裁剪后的端点」判定，而非整条注释的端点
      const flags =
        bar.strand === 1
          ? { five: !fullCircle && normFive === from, three: !fullCircle && normThree === to }
          : { five: !fullCircle && normFive === to, three: !fullCircle && normThree === from };
      const points = barPolygon(bar, flags, x0, x1, top, bottom, (8 / 12) * fs);
      if (points === null) {
        continue;
      }
      items.push({
        kind: 'path',
        points,
        closed: true,
        fill: bar.fill,
        fillOpacity: 0.92,
        stroke: bar.stroke,
        strokeWidth: 0.5,
        strokeOpacity: 0.9,
      });
      const label = fitLabel(bar.name, x1 - x0 - 6, labelSize, monoAdvance);
      if (label !== '') {
        const font = isMono(label) ? 'mono' : 'sans';
        const width = textWidth(label, labelSize, font, monoAdvance);
        items.push({
          kind: 'text',
          x: x0 + (x1 - x0 - width) / 2,
          y: top + K.featureBar * fs * 0.5 + labelSize * 0.35,
          text: label,
          size: labelSize,
          color: GP.text,
          font,
        });
      }
    }
  }

  // ---- ORF 轨道（浅色箭头条 + 居中小字） ----
  for (const bar of bars) {
    if (bar.kind !== 'orf') {
      continue;
    }
    const from = Math.max(bar.start, block.start);
    const to = Math.min(bar.end, limit);
    if (to <= from) {
      continue;
    }
    const x0 = colX(from);
    const x1 = colX(to);
    const laneTop = orfTop + bar.lane * K.orfLane * fs;
    const top = laneTop + K.orfPad * fs;
    const points = barPolygon(
      bar,
      { five: true, three: true },
      x0,
      x1,
      top,
      top + K.orfBar * fs,
      (6 / 12) * fs,
    );
    if (points === null) {
      continue;
    }
    items.push({
      kind: 'path',
      points,
      closed: true,
      fill: bar.fill,
      fillOpacity: 0.8,
    });
    if (x1 - x0 > (48 / 12) * fs) {
      const size = fs * 0.58;
      const label = fitLabel(bar.name, x1 - x0 - 4, size, monoAdvance);
      if (label !== '') {
        const font = isMono(label) ? 'mono' : 'sans';
        const width = textWidth(label, size, font, monoAdvance);
        items.push({
          kind: 'text',
          x: x0 + (x1 - x0 - width) / 2,
          y: top + K.orfBar * fs * 0.5 + size * 0.35,
          text: label,
          size,
          color: GP.text,
          font,
        });
      }
    }
  }

  // ---- 翻译行：每密码子一个分类色 chip（终止密码子为 ×，灰 chip） ----
  if (block.aa) {
    const chipTop = aaTop + ((K.aaRow - K.aaChip) / 2) * fs;
    const chipH = K.aaChip * fs;
    /** 残段字母与 chip 边缘的间距（对应序列页 2px） */
    const aaPad = baseW * (2 / 12);
    for (const [key, aa] of model.codonAa) {
      const codonEnd = key + 3;
      // 跨块密码子：只画落在本块内的那一段，而不是整段跳过
      if (codonEnd <= block.start || key >= limit) {
        continue;
      }
      const visStart = Math.max(key, block.start);
      const visEnd = Math.min(codonEnd, limit);
      const full = visStart === key && visEnd === codonEnd;
      const left = colX(visStart) + (visStart > block.start ? 0.4 : 0);
      const rightEdge = colX(visEnd) - (visEnd < limit ? 0.4 : 0);
      const width = Math.max(baseW * 0.9, rightEdge - left);
      items.push({
        kind: 'rect',
        x: left,
        y: chipTop,
        w: width,
        h: chipH,
        fill: gpAaColor(aa),
        stroke: shade(gpAaColor(aa), 0.8),
        strokeWidth: 0.4,
      });
      const size = fs * 0.95;
      const text = aa === '*' ? '×' : aa;
      const widthOf = textWidth(text, size, 'mono', monoAdvance);
      if (widthOf < width - (full ? 1 : 0)) {
        // 完整密码子居中；块尾残段靠右、下块头残段靠左（与序列页一致）；
        // 残段太窄时改为居中，避免字母压到 chip 外
        const tight = width - widthOf < aaPad * 2;
        const x = full || tight
          ? left + (width - widthOf) / 2
          : visStart < key
            ? left + aaPad
            : left + width - widthOf - aaPad;
        items.push({
          kind: 'text',
          x,
          y: chipTop + chipH * 0.74,
          text,
          size,
          color: '#1F2937',
          font: 'mono',
        });
      }
    }
  }

  // ---- 刻度尺：数字在上、横线居中、5bp 短刻 / 10bp 长刻 ----
  if (model.showRuler) {
    const bandH = K.rulerH * fs;
    const lineY = rulerTop + bandH * K.rulerLine;
    const tallHalf = bandH * K.tickTall;
    const shortHalf = bandH * K.tickShort;
    items.push({
      kind: 'line',
      x1: marginX,
      y1: lineY,
      x2: contentRight,
      y2: lineY,
      color: TICK_COLOR,
      width: K.tickW,
      opacity: 0.45,
    });
    for (let base = block.start; base < limit; base += 1) {
      const mod = base % 10;
      if (mod !== 0 && mod !== 5) {
        continue;
      }
      const tall = mod === 0;
      const x = colX(base) + baseW / 2;
      const half = tall ? tallHalf : shortHalf;
      items.push({
        kind: 'line',
        x1: x,
        y1: lineY - half,
        x2: x,
        y2: lineY + half,
        color: TICK_COLOR,
        width: K.tickW,
        opacity: tall ? 0.9 : 0.55,
      });
      if (tall) {
        const label = groupThousands(base + 1);
        const width = textWidth(label, rulerSize, 'mono', monoAdvance);
        const labelX = Math.max(marginX, Math.min(x - width / 2, contentRight - width));
        items.push({
          kind: 'text',
          x: labelX,
          y: rulerTop + bandH * K.rulerNumBaseline,
          text: label,
          size: rulerSize,
          color: NUMBER_COLOR,
          font: 'mono',
        });
      }
    }
  }

  // ---- 块底细分隔线（与序列页一致的分块留白） ----
  items.push({
    kind: 'line',
    x1: marginX,
    y1: blockTop + block.contentH - K.blockTail * fs * 0.5,
    x2: contentRight,
    y2: blockTop + block.contentH - K.blockTail * fs * 0.5,
    color: GP.border,
    width: 0.6,
    opacity: 0.7,
  });
}

/** PDF（Letter 612×792）默认版式 */
export function pdfPlanOptions(): SeqPlanOptions {
  return {
    pageW: 612,
    pageH: 792,
    marginX: 36,
    baseW: 5.04,
    monoAdvance: 0.5,
    firstTop: 78,
    pageTop: 63.6,
    bottomLimit: 745,
    footerY: 774,
    titleSize: 17.28,
    headerSize: 8.64,
    mode: 'page',
  };
}

/** PPT（16:9 960×540）默认版式 */
export function pptPlanOptions(): SeqPlanOptions {
  return {
    pageW: 960,
    pageH: 540,
    marginX: 159,
    baseW: 6.0,
    monoAdvance: 0.6,
    firstTop: 84,
    pageTop: 68,
    bottomLimit: 512,
    footerY: 524,
    titleSize: 22,
    headerSize: 10,
    mode: 'slide',
  };
}

/**
 * 图谱 SVG → 16:9 PPTX（全部为原生矢量形状，0 张图片）。
 *
 * 支持图谱里实际出现的全部图元：circle / ellipse / rect(圆角) / line / path /
 * polygon / polyline / text / textPath。所有几何都按浏览器的 getCTM()
 * 变换到 SVG 视口坐标，再等比放到 16:9 幻灯片中央；文字逐字保留可编辑，
 * 弧线文字按切线逐字摆放（与 SVG 导出的逐字文本一致）。
 *
 * 尺寸固定：调用方在「导出模式」（重置缩放后的默认视图）下取 SVG，
 * 因此导出结果与用户当前放大 / 平移 / 旋转无关。
 */
import { buildSingleSlidePptx } from '../../io/pptx';
import type { SvgContentBounds } from './svgExportBounds';
import {
  attrNumber,
  matrixOf,
  matrixScale,
  parseColor,
  parsePathData,
  parsePoints,
  transformPoint,
  type Matrix,
  type SubPath,
} from './svgToPdf';

/** 96 dpi 下 1 CSS px = 9525 EMU */
const EMU_PER_PX = 9525;
/** 16:9 幻灯片（13.333 × 7.5 in） */
const SLIDE_W = 12192000;
const SLIDE_H = 6858000;
/** 图谱四周至少留 0.4 in */
const SLIDE_MARGIN = 365760;
/** PowerPoint 文字行高按字号 1.35 倍做盒高 */
const TEXT_LINE = 1.35;
/** Arial 基线以下的 descent 约 0.212 em */
const TEXT_DESCENT = 0.212;

type Rgb = [number, number, number];

const SKIP_TAGS = new Set([
  'defs',
  'clippath',
  'lineargradient',
  'radialgradient',
  'pattern',
  'marker',
  'filter',
  'style',
  'title',
  'desc',
  'metadata',
  'symbol',
  'textpath',
  'tspan',
]);

interface ColorValue {
  rgb: Rgb;
  alpha: number;
}

interface Paint {
  fill: ColorValue | null;
  stroke: ColorValue | null;
  /** 已乘上元素 opacity */
  opacity: number;
  strokeWidth: number;
  cap: 'flat' | 'rnd' | 'sq';
  join: 'miter' | 'round' | 'bevel';
  dash: number[] | null;
}

interface Projection {
  /** 1 SVG px 在幻灯片上的 CSS px 数 */
  scale: number;
  /** 幻灯片内居中偏移（EMU） */
  offsetX: number;
  offsetY: number;
  boundsX: number;
  boundsY: number;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.min(1, Math.max(0, value));
}

function parseColorWithAlpha(value: string | null | undefined): ColorValue | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = value.trim();
  if (text === '' || text === 'none' || text === 'transparent' || text.startsWith('url(')) {
    return null;
  }
  let alpha = 1;
  const match = text.match(/^rgba?\(([^)]+)\)$/i);
  if (match !== null) {
    const parts = match[1]
      .split(/[,\s/]+/)
      .filter((part) => part !== '')
      .map((part) => Number.parseFloat(part));
    if (parts.length >= 4 && Number.isFinite(parts[3])) {
      alpha = clamp01(parts[3]);
    }
  }
  const rgb = parseColor(text);
  if (rgb === null) {
    return null;
  }
  return { rgb, alpha };
}

function colorXml(value: ColorValue, extraAlpha = 1): string {
  const hex = value.rgb
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  const alpha = clamp01(value.alpha * extraAlpha);
  const alphaXml =
    alpha < 0.999 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : '';
  return `<a:srgbClr val="${hex}">${alphaXml}</a:srgbClr>`;
}

function parseDash(value: string): number[] | null {
  if (value === '' || value === 'none') {
    return null;
  }
  const parts = value
    .split(/[,\s]+/)
    .map((part) => Number.parseFloat(part))
    .filter((part) => Number.isFinite(part) && part > 0);
  return parts.length === 0 ? null : parts.slice(0, 4);
}

function strokePaint(element: Element, matrix: Matrix | null): Paint {
  const style = window.getComputedStyle(element);
  const ownOpacity = Number.parseFloat(style.opacity || '1');
  const fillOpacity = Number.parseFloat(style.fillOpacity || '1');
  const strokeOpacity = Number.parseFloat(style.strokeOpacity || '1');
  const fill = parseColorWithAlpha(style.fill);
  const stroke = parseColorWithAlpha(style.stroke);
  let strokeWidth = Number.parseFloat(style.strokeWidth || '0');
  if (!Number.isFinite(strokeWidth)) {
    strokeWidth = 0;
  }
  if (matrix !== null) {
    strokeWidth *= matrixScale(matrix);
  }
  const capRaw = style.strokeLinecap;
  const joinRaw = style.strokeLinejoin;
  if (fill !== null) {
    fill.alpha *= clamp01(fillOpacity);
  }
  if (stroke !== null) {
    stroke.alpha *= clamp01(strokeOpacity);
  }
  return {
    fill,
    stroke,
    opacity: clamp01(ownOpacity),
    strokeWidth,
    cap: capRaw === 'round' ? 'rnd' : capRaw === 'square' ? 'sq' : 'flat',
    join: joinRaw === 'round' ? 'round' : joinRaw === 'bevel' ? 'bevel' : 'miter',
    dash: parseDash(style.strokeDasharray),
  };
}

let measureContext: CanvasRenderingContext2D | null = null;
function measureText(text: string, sizePx: number, weight: number): number {
  if (typeof document === 'undefined') {
    return text.length * sizePx * 0.6;
  }
  if (measureContext === null) {
    measureContext = document.createElement('canvas').getContext('2d');
  }
  if (measureContext === null) {
    return text.length * sizePx * 0.6;
  }
  measureContext.font = `${weight >= 600 ? 700 : 400} ${sizePx}px Arial, Helvetica, sans-serif`;
  return measureContext.measureText(text).width;
}

/** 圆角矩形：四角各用 8 段折线逼近（与圆弧采样一致，视觉无棱角） */
function roundedRectPoints(
  matrix: Matrix,
  x: number,
  y: number,
  width: number,
  height: number,
  rx: number,
  ry: number,
): SubPath {
  const radX = Math.max(0, Math.min(rx, width / 2));
  const radY = Math.max(0, Math.min(ry, height / 2));
  const points: Array<[number, number]> = [];
  const push = (px: number, py: number): void => {
    points.push(transformPoint(matrix, px, py));
  };
  if (radX <= 0.01 || radY <= 0.01) {
    push(x, y);
    push(x + width, y);
    push(x + width, y + height);
    push(x, y + height);
    return { points, closed: true };
  }
  const steps = 8;
  const corners: Array<[number, number, number]> = [
    [x + width - radX, y + radY, -Math.PI / 2],
    [x + width - radX, y + height - radY, 0],
    [x + radX, y + height - radY, Math.PI / 2],
    [x + radX, y + radY, Math.PI],
  ];
  push(x + radX, y);
  push(x + width - radX, y);
  for (const [cx, cy, start] of corners) {
    for (let step = 1; step <= steps; step += 1) {
      const angle = start + (Math.PI / 2) * (step / steps);
      push(cx + radX * Math.cos(angle), cy + radY * Math.sin(angle));
    }
  }
  return { points, closed: true };
}

function ellipsePoints(
  matrix: Matrix,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): SubPath {
  const points: Array<[number, number]> = [];
  const steps = 72;
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    points.push(transformPoint(matrix, cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)));
  }
  return { points, closed: true };
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(subPaths: readonly SubPath[]): Box | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const subPath of subPaths) {
    for (const [x, y] of subPath.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

/** 把 SVG 的一组子路径变成原生 DrawingML 形状（custGeom，无图片） */
function shapeXml(
  projection: Projection,
  id: number,
  subPaths: readonly SubPath[],
  paint: Paint,
): string {
  const box = boundsOf(subPaths);
  if (box === null) {
    return '';
  }
  const px = (value: number): number =>
    Math.round((value - projection.boundsX) * projection.scale * EMU_PER_PX + projection.offsetX);
  const py = (value: number): number =>
    Math.round((value - projection.boundsY) * projection.scale * EMU_PER_PX + projection.offsetY);

  const left = px(box.minX);
  const top = py(box.minY);
  const width = Math.max(1, px(box.maxX) - left);
  const height = Math.max(1, py(box.maxY) - top);

  const toLocalX = (value: number): number => {
    const out = px(value) - left;
    return Math.max(0, Math.min(width, out));
  };
  const toLocalY = (value: number): number => {
    const out = py(value) - top;
    return Math.max(0, Math.min(height, out));
  };

  const parts: string[] = [];
  let anyClosed = false;
  for (const subPath of subPaths) {
    if (subPath.points.length < 2) {
      continue;
    }
    const [first, ...rest] = subPath.points;
    parts.push(`<a:moveTo><a:pt x="${toLocalX(first[0])}" y="${toLocalY(first[1])}"/></a:moveTo>`);
    for (const [x, y] of rest) {
      parts.push(`<a:lnTo><a:pt x="${toLocalX(x)}" y="${toLocalY(y)}"/></a:lnTo>`);
    }
    if (subPath.closed) {
      parts.push('<a:close/>');
      anyClosed = true;
    }
  }
  if (parts.length === 0) {
    return '';
  }

  const hasFill = paint.fill !== null && anyClosed;
  const hasStroke = paint.stroke !== null && paint.strokeWidth > 0.01;
  if (!hasFill && !hasStroke) {
    return '';
  }

  const fillXml =
    paint.fill === null || !anyClosed
      ? '<a:noFill/>'
      : `<a:solidFill>${colorXml(paint.fill, paint.opacity)}</a:solidFill>`;

  let lineXml = '<a:ln><a:noFill/></a:ln>';
  if (hasStroke && paint.stroke !== null) {
    let dash = '<a:prstDash val="solid"/>';
    if (paint.dash !== null && paint.strokeWidth > 0.01) {
      const onPx = paint.dash[0];
      const offPx = paint.dash[1] ?? paint.dash[0];
      const percent = (value: number): number =>
        Math.max(1000, Math.round((value / paint.strokeWidth) * 100000));
      dash = `<a:custDash><a:ds d="${percent(onPx)}" sp="${percent(offPx)}"/></a:custDash>`;
    }
    const join =
      paint.join === 'round'
        ? '<a:round/>'
        : paint.join === 'bevel'
          ? '<a:bevel/>'
          : '<a:miter lim="800000"/>';
    lineXml =
      `<a:ln w="${Math.max(1, Math.round(paint.strokeWidth * projection.scale * EMU_PER_PX))}" ` +
      `cap="${paint.cap}" cmpd="sng" algn="ctr">` +
      `<a:solidFill>${colorXml(paint.stroke, paint.opacity)}</a:solidFill>` +
      `${dash}${join}</a:ln>`;
  }

  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${left}" y="${top}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>` +
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>' +
    '<a:rect l="l" t="t" r="r" b="b"/>' +
    `<a:pathLst><a:path w="${width}" h="${height}" fill="${hasFill ? 'norm' : 'none'}" stroke="${
      hasStroke ? '1' : '0'
    }">${parts.join('')}</a:path></a:pathLst></a:custGeom>` +
    `${fillXml}${lineXml}</p:spPr>` +
    '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>'
  );
}

interface TextPlacement {
  text: string;
  /** SVG 视口坐标（基线或垂直中心） */
  x: number;
  y: number;
  /** 屏幕角度（度，顺时针为正） */
  angle: number;
  fontSizePx: number;
  weight: number;
  color: ColorValue;
  anchor: 'start' | 'middle' | 'end';
  /** dominant-baseline=middle：y 是垂直中心；否则 y 是基线 */
  middle: boolean;
  opacity: number;
}

function textXml(projection: Projection, id: number, item: TextPlacement): string {
  const content = item.text.replace(/\s+/g, ' ').trim();
  if (content === '' || item.fontSizePx <= 0.1) {
    return '';
  }
  const scale = projection.scale;
  const widthPx = Math.max(2, measureText(content, item.fontSizePx, item.weight) + 2) * scale;
  const heightPx = item.fontSizePx * TEXT_LINE * scale;
  const anchor = item.anchor;

  const dx = anchor === 'middle' ? 0 : anchor === 'start' ? -widthPx / 2 : widthPx / 2;
  // d = 文本框中心 → SVG 文字锚点的偏移。
  // middle：锚点就是中心；baseline：锚点在中心下方（半个盒高再减 descent）。
  const dy = item.middle ? 0 : heightPx / 2 - item.fontSizePx * TEXT_DESCENT * scale;

  const rad = (item.angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // 目标：旋转后「文本框锚点」正好落在 SVG 文字锚点上 → 反推文本框中心
  const rotatedX = dx * cos - dy * sin;
  const rotatedY = dx * sin + dy * cos;
  const anchorX = (item.x - projection.boundsX) * scale;
  const anchorY = (item.y - projection.boundsY) * scale;
  const centerX = anchorX - rotatedX;
  const centerY = anchorY - rotatedY;

  const left = Math.round((centerX - widthPx / 2) * EMU_PER_PX + projection.offsetX);
  const top = Math.round((centerY - heightPx / 2) * EMU_PER_PX + projection.offsetY);
  const width = Math.max(1, Math.round(widthPx * EMU_PER_PX));
  const height = Math.max(1, Math.round(heightPx * EMU_PER_PX));
  const sizeHundredths = Math.max(100, Math.round(item.fontSizePx * scale * 0.75 * 100));
  const rot = Math.round(item.angle * 60000);
  const bold = item.weight >= 600 ? ' b="1"' : '';
  const align = anchor === 'middle' ? 'ctr' : anchor === 'end' ? 'r' : 'l';

  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm${Math.abs(rot) > 0 ? ` rot="${rot}"` : ''}>` +
    `<a:off x="${left}" y="${top}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
    '<p:txBody><a:bodyPr wrap="none" vertOverflow="overflow" horzOverflow="overflow" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr>' +
    '<a:lstStyle/>' +
    `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc>` +
    '<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>' +
    `<a:r><a:rPr lang="en-US" altLang="zh-CN" sz="${sizeHundredths}"${bold} dirty="0">` +
    `<a:solidFill>${colorXml(item.color, item.opacity)}</a:solidFill>` +
    '<a:latin typeface="Arial"/><a:ea typeface="Microsoft YaHei"/></a:rPr>' +
    `<a:t xml:space="preserve">${escapeXml(content)}</a:t></a:r></a:p></p:txBody></p:sp>`
  );
}

function textColor(element: Element): ColorValue {
  const style = window.getComputedStyle(element);
  const fill = parseColorWithAlpha(style.fill);
  return fill ?? { rgb: [0, 0, 0], alpha: 1 };
}

function textBaselineMiddle(element: Element): boolean {
  const style = window.getComputedStyle(element);
  return style.dominantBaseline === 'middle' || style.dominantBaseline === 'central';
}

function textAnchorOf(element: Element): 'start' | 'middle' | 'end' {
  const style = window.getComputedStyle(element).textAnchor;
  return style === 'middle' ? 'middle' : style === 'end' ? 'end' : 'start';
}

function textWeightOf(element: Element): number {
  const weight = Number.parseInt(window.getComputedStyle(element).fontWeight || '400', 10);
  return Number.isFinite(weight) ? weight : 400;
}

function textFontSize(element: Element): number {
  const size = Number.parseFloat(window.getComputedStyle(element).fontSize || '0');
  return Number.isFinite(size) ? size : 0;
}

/** 弧线文字：逐字拆开（与 SVG 导出的 flattenTextPaths 完全同一套算法） */
function textPathPlacements(
  element: SVGTextElement,
  opacity: number,
  matrix: Matrix,
): TextPlacement[] {
  const textPath = element.querySelector('textPath');
  if (textPath === null) {
    return [];
  }
  const href = textPath.getAttribute('href') ?? textPath.getAttribute('xlink:href');
  if (href === null || !href.startsWith('#')) {
    return [];
  }
  const geometry = element.ownerDocument.getElementById(href.slice(1));
  if (!(geometry instanceof SVGPathElement)) {
    return [];
  }
  const content = textPath.textContent ?? '';
  if (content === '') {
    return [];
  }
  const pathMatrix = matrixOf(geometry) ?? matrix;
  const style = window.getComputedStyle(element);
  const fontSize = textFontSize(element);
  if (fontSize <= 0) {
    return [];
  }
  const weight = textWeightOf(element);
  const color = textColor(element);
  const length = geometry.getTotalLength();
  if (length <= 0) {
    return [];
  }
  const widths = Array.from(content, (char) => measureText(char, fontSize, weight));
  const total = widths.reduce((sum, width) => sum + width, 0);
  const offsetRaw = textPath.getAttribute('startOffset') ?? '0';
  let start = offsetRaw.endsWith('%')
    ? (Number.parseFloat(offsetRaw) / 100) * length
    : Number.parseFloat(offsetRaw) || 0;
  const anchorRaw = textPath.getAttribute('text-anchor') ?? element.getAttribute('text-anchor');
  if (anchorRaw === 'middle') {
    start -= total / 2;
  } else if (anchorRaw === 'end') {
    start -= total;
  }

  const placements: TextPlacement[] = [];
  let walked = 0;
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const distance = Math.min(length, Math.max(0, start + walked + widths[index] / 2));
    walked += widths[index];
    const point = geometry.getPointAtLength(distance);
    const ahead = geometry.getPointAtLength(Math.min(length, distance + 0.6));
    const localAngle = (Math.atan2(ahead.y - point.y, ahead.x - point.x) * 180) / Math.PI;
    const [x, y] = transformPoint(pathMatrix, point.x, point.y);
    const baseAngle = (Math.atan2(pathMatrix.b, pathMatrix.a) * 180) / Math.PI;
    placements.push({
      text: char,
      x,
      y,
      angle: baseAngle + localAngle,
      fontSizePx: fontSize * matrixScale(pathMatrix),
      weight,
      color,
      anchor: 'middle',
      middle: false,
      opacity,
    });
  }
  return placements;
}

function elementTransform(element: Element): Matrix {
  return (
    matrixOf(element) ?? {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    }
  );
}

/** 把当前 SVG（必须是导出模式下的默认视图）转换成单页 PPTX 字节 */
export function buildMapPptx(svg: SVGSVGElement, bounds: SvgContentBounds): Uint8Array {
  const widthPx = Math.max(1, bounds.width);
  const heightPx = Math.max(1, bounds.height);
  const fit = Math.min(
    1,
    (SLIDE_W - SLIDE_MARGIN * 2) / (widthPx * EMU_PER_PX),
    (SLIDE_H - SLIDE_MARGIN * 2) / (heightPx * EMU_PER_PX),
  );
  const projection: Projection = {
    scale: fit,
    offsetX: Math.round((SLIDE_W - widthPx * fit * EMU_PER_PX) / 2),
    offsetY: Math.round((SLIDE_H - heightPx * fit * EMU_PER_PX) / 2),
    boundsX: bounds.x,
    boundsY: bounds.y,
  };

  let nextId = 2;
  const shapes: string[] = [];

  const addShape = (subPaths: readonly SubPath[], paint: Paint): void => {
    const xml = shapeXml(projection, nextId, subPaths, paint);
    if (xml === '') {
      return;
    }
    shapes.push(xml);
    nextId += 1;
  };

  const addText = (item: TextPlacement): void => {
    const xml = textXml(projection, nextId, item);
    if (xml === '') {
      return;
    }
    shapes.push(xml);
    nextId += 1;
  };

  const walk = (element: Element, inheritedOpacity: number): void => {
    const tag = element.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) {
      return;
    }
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return;
    }
    const opacity = inheritedOpacity * clamp01(Number.parseFloat(style.opacity || '1'));
    if (opacity <= 0.01) {
      return;
    }

    if (tag === 'text') {
      const text = element as SVGTextElement;
      if (text.querySelector('textPath') !== null) {
        const matrix = elementTransform(text);
        for (const item of textPathPlacements(text, opacity, matrix)) {
          addText(item);
        }
        return;
      }
      const content = (text.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (content === '') {
        return;
      }
      const matrix = elementTransform(text);
      const [x, y] = transformPoint(matrix, attrNumber(text, 'x'), attrNumber(text, 'y'));
      addText({
        text: content,
        x,
        y,
        angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
        fontSizePx: textFontSize(text) * matrixScale(matrix),
        weight: textWeightOf(text),
        color: textColor(text),
        anchor: textAnchorOf(text),
        middle: textBaselineMiddle(text),
        opacity,
      });
      return;
    }

    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      for (const child of Array.from(element.children)) {
        walk(child, opacity);
      }
      return;
    }

    const matrix = elementTransform(element);
    const paint = strokePaint(element, matrix);
    paint.opacity *= opacity;

    if (tag === 'path') {
      addShape(parsePathData(element.getAttribute('d') ?? ''), paint);
      return;
    }
    if (tag === 'circle' || tag === 'ellipse') {
      const cx = attrNumber(element, 'cx');
      const cy = attrNumber(element, 'cy');
      const rx = tag === 'circle' ? attrNumber(element, 'r') : attrNumber(element, 'rx');
      const ry = tag === 'circle' ? attrNumber(element, 'r') : attrNumber(element, 'ry');
      if (rx > 0 && ry > 0) {
        addShape([ellipsePoints(matrix, cx, cy, rx, ry)], paint);
      }
      return;
    }
    if (tag === 'rect') {
      const x = attrNumber(element, 'x');
      const y = attrNumber(element, 'y');
      const width = attrNumber(element, 'width');
      const height = attrNumber(element, 'height');
      if (width <= 0 || height <= 0) {
        return;
      }
      const rx = attrNumber(element, 'rx', attrNumber(element, 'ry'));
      const ry = attrNumber(element, 'ry', attrNumber(element, 'rx'));
      addShape([roundedRectPoints(matrix, x, y, width, height, rx, ry)], paint);
      return;
    }
    if (tag === 'line') {
      const subPath: SubPath = {
        points: [
          transformPoint(matrix, attrNumber(element, 'x1'), attrNumber(element, 'y1')),
          transformPoint(matrix, attrNumber(element, 'x2'), attrNumber(element, 'y2')),
        ],
        closed: false,
      };
      addShape([subPath], paint);
      return;
    }
    if (tag === 'polygon' || tag === 'polyline') {
      const points = parsePoints(element).map(([x, y]) => transformPoint(matrix, x, y));
      addShape([{ points, closed: tag === 'polygon' }], paint);
    }
  };

  for (const child of Array.from(svg.children)) {
    walk(child, 1);
  }

  return buildSingleSlidePptx(shapes.join(''));
}

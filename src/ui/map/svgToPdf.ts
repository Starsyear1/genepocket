/**
 * 把当前图谱 <svg>（含缩放 / 平移 / 旋转）转成矢量 PDF：
 * 文字是真实文本（Noto Sans SC 内嵌子集），曲线是矢量路径，
 * 所有图元都可在 Illustrator / PDF 编辑器里单独选中、改色、改字。
 * 页面不再铺整页底色，只保留图谱本身的线条与文字。
 */
import { createVectorPdf } from '../../core/pdfVector';

export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface SubPath {
  points: Array<[number, number]>;
  closed: boolean;
}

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
]);

const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
};

export function parseColor(value: string | null | undefined): [number, number, number] | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = value.trim();
  if (text === '' || text === 'none' || text === 'transparent' || text.startsWith('url(')) {
    return null;
  }
  if (NAMED_COLORS[text] !== undefined) {
    return NAMED_COLORS[text];
  }
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
    return null;
  }
  const match = text.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/i,
  );
  if (match !== null) {
    return [
      Math.round(Number(match[1])),
      Math.round(Number(match[2])),
      Math.round(Number(match[3])),
    ];
  }
  return null;
}

export function attrNumber(element: Element, name: string, fallback = 0): number {
  const raw = element.getAttribute(name);
  if (raw === null) {
    return fallback;
  }
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function matrixOf(element: Element): Matrix | null {
  const graphics = element as SVGGraphicsElement;
  if (typeof graphics.getCTM !== 'function') {
    return null;
  }
  const matrix = graphics.getCTM();
  if (matrix === null) {
    return null;
  }
  return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: matrix.e, f: matrix.f };
}

export function transformPoint(matrix: Matrix, x: number, y: number): [number, number] {
  return [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f];
}

export function matrixScale(matrix: Matrix): number {
  return Math.max(0.001, Math.hypot(matrix.a, matrix.b));
}

export function parsePoints(element: Element): Array<[number, number]> {
  const raw = element.getAttribute('points') ?? '';
  const nums = raw.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const points: Array<[number, number]> = [];
  for (let index = 0; index + 1 < nums.length; index += 2) {
    points.push([Number(nums[index]), Number(nums[index + 1])]);
  }
  return points;
}

/** 把 SVG path 的 d 拆成折线子路径（曲线 / 圆弧按约 2.5° 步长采样）。 */
export function parsePathData(d: string): SubPath[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const subPaths: SubPath[] = [];
  let current: SubPath | null = null;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let previousCubic: [number, number] | null = null;
  let previousQuad: [number, number] | null = null;
  let command = '';
  let index = 0;

  const add = (px: number, py: number): void => {
    if (current === null) {
      current = { points: [], closed: false };
      subPaths.push(current);
    }
    current.points.push([px, py]);
  };
  const number = (): number => {
    const value = Number(tokens[index]);
    index += 1;
    return Number.isFinite(value) ? value : 0;
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void => {
    const steps = 20;
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const mt = 1 - t;
      const px = mt * mt * mt * x + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
      const py = mt * mt * mt * y + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
      add(px, py);
    }
    previousCubic = [x2, y2];
    previousQuad = null;
    x = x3;
    y = y3;
  };
  const quad = (x1: number, y1: number, x2: number, y2: number): void => {
    const steps = 14;
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const mt = 1 - t;
      add(mt * mt * x + 2 * mt * t * x1 + t * t * x2, mt * mt * y + 2 * mt * t * y1 + t * t * y2);
    }
    previousQuad = [x1, y1];
    previousCubic = null;
    x = x2;
    y = y2;
  };
  const arc = (
    rx: number,
    ry: number,
    rotation: number,
    largeArc: boolean,
    sweep: boolean,
    endX: number,
    endY: number,
  ): void => {
    const rxs = Math.abs(rx);
    const rys = Math.abs(ry);
    if (rxs < 1e-6 || rys < 1e-6 || (x === endX && y === endY)) {
      x = endX;
      y = endY;
      add(x, y);
      return;
    }
    const phi = (rotation * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const dx = (x - endX) / 2;
    const dy = (y - endY) / 2;
    const x1p = cos * dx + sin * dy;
    const y1p = -sin * dx + cos * dy;
    const lambda = (x1p * x1p) / (rxs * rxs) + (y1p * y1p) / (rys * rys);
    const scale = lambda > 1 ? Math.sqrt(lambda) : 1;
    const arx = rxs * scale;
    const ary = rys * scale;
    const numerator = arx * arx * ary * ary - arx * arx * y1p * y1p - ary * ary * x1p * x1p;
    const denominator = arx * arx * y1p * y1p + ary * ary * x1p * x1p;
    const coef =
      (largeArc === sweep ? -1 : 1) *
      Math.sqrt(Math.max(0, numerator / Math.max(1e-9, denominator)));
    const cxp = (coef * arx * y1p) / ary;
    const cyp = (-coef * ary * x1p) / arx;
    const centerX = cos * cxp - sin * cyp + (x + endX) / 2;
    const centerY = sin * cxp + cos * cyp + (y + endY) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number): number => {
      const dot = ux * vx + uy * vy;
      const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      const value = Math.acos(Math.max(-1, Math.min(1, dot / Math.max(1e-9, len))));
      return ux * vy - uy * vx < 0 ? -value : value;
    };
    const theta1 = angle(1, 0, (x1p - cxp) / arx, (y1p - cyp) / ary);
    let delta = angle(
      (x1p - cxp) / arx,
      (y1p - cyp) / ary,
      (-x1p - cxp) / arx,
      (-y1p - cyp) / ary,
    );
    if (!sweep && delta > 0) {
      delta -= Math.PI * 2;
    } else if (sweep && delta < 0) {
      delta += Math.PI * 2;
    }
    const steps = Math.max(6, Math.ceil(Math.abs(delta) / ((Math.PI / 180) * 2.5)));
    for (let step = 1; step <= steps; step += 1) {
      const theta = theta1 + (delta * step) / steps;
      add(
        centerX + arx * Math.cos(theta) * cos - ary * Math.sin(theta) * sin,
        centerY + arx * Math.cos(theta) * sin + ary * Math.sin(theta) * cos,
      );
    }
    x = endX;
    y = endY;
    previousCubic = null;
    previousQuad = null;
  };

  while (index < tokens.length) {
    const token = tokens[index];
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      index += 1;
      if (command === 'Z' || command === 'z') {
        if (current !== null) {
          current.closed = true;
        }
        x = startX;
        y = startY;
        current = null;
        previousCubic = null;
        previousQuad = null;
        continue;
      }
    }
    if (command === '') {
      index += 1;
      continue;
    }
    const relative = command === command.toLowerCase();
    const cmd = command.toUpperCase();
    if (cmd === 'M') {
      const px = number() + (relative ? x : 0);
      const py = number() + (relative ? y : 0);
      x = px;
      y = py;
      startX = px;
      startY = py;
      current = { points: [[px, py]], closed: false };
      subPaths.push(current);
      command = relative ? 'l' : 'L';
    } else if (cmd === 'L') {
      x = number() + (relative ? x : 0);
      y = number() + (relative ? y : 0);
      add(x, y);
      previousCubic = null;
      previousQuad = null;
    } else if (cmd === 'H') {
      x = number() + (relative ? x : 0);
      add(x, y);
      previousCubic = null;
      previousQuad = null;
    } else if (cmd === 'V') {
      y = number() + (relative ? y : 0);
      add(x, y);
      previousCubic = null;
      previousQuad = null;
    } else if (cmd === 'C') {
      const x1 = number() + (relative ? x : 0);
      const y1 = number() + (relative ? y : 0);
      const x2 = number() + (relative ? x : 0);
      const y2 = number() + (relative ? y : 0);
      const x3 = number() + (relative ? x : 0);
      const y3 = number() + (relative ? y : 0);
      cubic(x1, y1, x2, y2, x3, y3);
    } else if (cmd === 'S') {
      const x2 = number() + (relative ? x : 0);
      const y2 = number() + (relative ? y : 0);
      const x3 = number() + (relative ? x : 0);
      const y3 = number() + (relative ? y : 0);
      const reflected: [number, number] =
        previousCubic === null ? [x, y] : [2 * x - previousCubic[0], 2 * y - previousCubic[1]];
      cubic(reflected[0], reflected[1], x2, y2, x3, y3);
    } else if (cmd === 'Q') {
      const x1 = number() + (relative ? x : 0);
      const y1 = number() + (relative ? y : 0);
      const x2 = number() + (relative ? x : 0);
      const y2 = number() + (relative ? y : 0);
      quad(x1, y1, x2, y2);
    } else if (cmd === 'T') {
      const x2 = number() + (relative ? x : 0);
      const y2 = number() + (relative ? y : 0);
      const reflected: [number, number] =
        previousQuad === null ? [x, y] : [2 * x - previousQuad[0], 2 * y - previousQuad[1]];
      quad(reflected[0], reflected[1], x2, y2);
    } else if (cmd === 'A') {
      const rx = number();
      const ry = number();
      const rotation = number();
      const largeArc = number() !== 0;
      const sweep = number() !== 0;
      const endX = number() + (relative ? x : 0);
      const endY = number() + (relative ? y : 0);
      arc(rx, ry, rotation, largeArc, sweep, endX, endY);
    } else {
      index += 1;
    }
  }

  return subPaths.filter((path) => path.points.length >= 2);
}

/** 把局部坐标点按 CTM 变换后拼成 PDF 可用的 SVG path 字符串 */
function buildPathData(subPaths: readonly SubPath[], matrix: Matrix): string {
  const parts: string[] = [];
  for (const subPath of subPaths) {
    const points = subPath.points;
    if (points.length < 2) {
      continue;
    }
    const [startX, startY] = transformPoint(matrix, points[0][0], points[0][1]);
    parts.push(`M ${startX.toFixed(2)} ${startY.toFixed(2)}`);
    for (let index = 1; index < points.length; index += 1) {
      const [px, py] = transformPoint(matrix, points[index][0], points[index][1]);
      parts.push(`L ${px.toFixed(2)} ${py.toFixed(2)}`);
    }
    if (subPath.closed) {
      parts.push('Z');
    }
  }
  return parts.join(' ');
}

function rectPoints(
  matrix: Matrix,
  x: number,
  y: number,
  width: number,
  height: number,
): SubPath {
  return {
    points: [
      transformPoint(matrix, x, y),
      transformPoint(matrix, x + width, y),
      transformPoint(matrix, x + width, y + height),
      transformPoint(matrix, x, y + height),
    ],
    closed: true,
  };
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

function pickAnchor(value: string | null | undefined): 'start' | 'middle' | 'end' {
  if (value === 'middle') {
    return 'middle';
  }
  if (value === 'end') {
    return 'end';
  }
  return 'start';
}

/** 把当前 <svg> 转成单页矢量 PDF（页面尺寸 = 内容外框 × 0.75 == 96dpi → 72dpi） */
export async function buildPdfFromSvg(
  svg: SVGSVGElement,
  bounds?: { x: number; y: number; width: number; height: number },
): Promise<Uint8Array> {
  const view = svg.ownerDocument.defaultView ?? window;
  const rect = svg.getBoundingClientRect();
  const offX = bounds?.x ?? 0;
  const offY = bounds?.y ?? 0;
  const widthPx = Math.max(1, Math.round(bounds?.width ?? rect.width));
  const heightPx = Math.max(1, Math.round(bounds?.height ?? rect.height));
  const scale = 0.75;
  const pageWidth = widthPx * scale;
  const pageHeight = heightPx * scale;

  const { lib, doc, font } = await createVectorPdf();
  const page = doc.addPage([pageWidth, pageHeight]);

  const paint = (element: Element): {
    fill: [number, number, number] | null;
    fillOpacity: number;
    stroke: [number, number, number] | null;
    strokeOpacity: number;
    strokeWidth: number;
    opacity: number;
  } => {
    const style = view.getComputedStyle(element);
    const opacity = Number.parseFloat(style.opacity || '1');
    const fillOpacity = Number.parseFloat(style.fillOpacity || '1');
    const strokeOpacity = Number.parseFloat(style.strokeOpacity || '1');
    return {
      fill: style.fill === 'none' ? null : parseColor(style.fill),
      fillOpacity: Number.isFinite(fillOpacity) ? fillOpacity : 1,
      stroke: style.stroke === 'none' ? null : parseColor(style.stroke),
      strokeOpacity: Number.isFinite(strokeOpacity) ? strokeOpacity : 1,
      strokeWidth: Number.parseFloat(style.strokeWidth || '0'),
      opacity: Number.isFinite(opacity) ? opacity : 1,
    };
  };

  const drawSubPaths = (
    subPaths: readonly SubPath[],
    matrix: Matrix,
    style: ReturnType<typeof paint>,
  ): void => {
    if (subPaths.length === 0) {
      return;
    }
    const data = buildPathData(subPaths, matrix);
    if (data === '') {
      return;
    }
    const scaleFactor = matrixScale(matrix);
    const fill = style.fill;
    const stroke = style.stroke;
    const borderWidth = style.strokeWidth * scaleFactor * scale;
    if (fill === null && (stroke === null || borderWidth <= 0)) {
      return;
    }
    page.drawSvgPath(data, {
      x: -offX * scale,
      y: pageHeight + offY * scale,
      scale,
      color:
        fill === null
          ? undefined
          : lib.rgb(fill[0] / 255, fill[1] / 255, fill[2] / 255),
      opacity: fill === null ? undefined : style.opacity * style.fillOpacity,
      borderColor:
        stroke === null || borderWidth <= 0
          ? undefined
          : lib.rgb(stroke[0] / 255, stroke[1] / 255, stroke[2] / 255),
      borderOpacity: stroke === null ? undefined : style.opacity * style.strokeOpacity,
      borderWidth: borderWidth > 0 ? borderWidth : undefined,
    });
  };

  const drawTextAt = (
    text: string,
    xSvg: number,
    ySvg: number,
    angleSvg: number,
    fontSizePx: number,
    colorRgb: [number, number, number],
    opacity: number,
    anchor: 'start' | 'middle' | 'end',
    baselineMiddle: boolean,
  ): void => {
    const textValue = text.replace(/\s+/g, ' ').trim();
    if (textValue === '') {
      return;
    }
    const size = fontSizePx * scale;
    if (size < 0.5) {
      return;
    }
    const angleRad = -angleSvg;
    const width = font.widthOfTextAtSize(textValue, size);
    const shift = anchor === 'middle' ? -width / 2 : anchor === 'end' ? -width : 0;
    let x = (xSvg - offX) * scale + Math.cos(angleRad) * shift;
    let y = pageHeight - (ySvg - offY) * scale + Math.sin(angleRad) * shift;
    if (baselineMiddle) {
      const drop = size * 0.36;
      x += Math.sin(angleRad) * drop;
      y -= Math.cos(angleRad) * drop;
    }
    page.drawText(textValue, {
      x,
      y,
      size,
      font,
      color: lib.rgb(colorRgb[0] / 255, colorRgb[1] / 255, colorRgb[2] / 255),
      opacity,
      rotate: lib.degrees((angleRad * 180) / Math.PI),
    });
  };

  const handleText = (element: Element): void => {
    const style = view.getComputedStyle(element);
    const matrix = matrixOf(element);
    if (matrix === null) {
      return;
    }
    const content = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (content === '') {
      return;
    }
    const fontSize = Number.parseFloat(style.fontSize || '12') * matrixScale(matrix);
    const color = parseColor(style.fill) ?? [0, 0, 0];
    const opacity = Number.parseFloat(style.opacity || '1');
    const anchor = pickAnchor(style.textAnchor);
    const baseline = style.dominantBaseline;
    const baselineMiddle = baseline === 'middle' || baseline === 'central';

    const textPath = element.querySelector('textPath');
    if (textPath !== null) {
      const href = textPath.getAttribute('href') ?? textPath.getAttribute('xlink:href') ?? '';
      const id = href.replace(/^#/, '');
      const target = svg.ownerDocument.getElementById(id) as SVGPathElement | null;
      if (target === null || !('getTotalLength' in target)) {
        return;
      }
      const total = target.getTotalLength();
      if (total <= 0) {
        return;
      }
      const rawOffset = textPath.getAttribute('startOffset') ?? '50%';
      const offset = rawOffset.endsWith('%')
        ? (Number.parseFloat(rawOffset) / 100) * total
        : Number.parseFloat(rawOffset);
      const at = Math.max(0, Math.min(total, Number.isFinite(offset) ? offset : 0));
      const before = target.getPointAtLength(Math.max(0, at - 0.5));
      const after = target.getPointAtLength(Math.min(total, at + 0.5));
      const [px, py] = transformPoint(matrix, before.x, before.y);
      const [qx, qy] = transformPoint(matrix, after.x, after.y);
      drawTextAt(
        content,
        (px + qx) / 2,
        (py + qy) / 2,
        Math.atan2(qy - py, qx - px),
        fontSize,
        color,
        Number.isFinite(opacity) ? opacity : 1,
        anchor,
        false,
      );
      return;
    }

    const [px, py] = transformPoint(matrix, attrNumber(element, 'x'), attrNumber(element, 'y'));
    drawTextAt(
      content,
      px,
      py,
      Math.atan2(matrix.b, matrix.a),
      fontSize,
      color,
      Number.isFinite(opacity) ? opacity : 1,
      anchor,
      baselineMiddle,
    );
  };

  const walk = (element: Element): void => {
    const tag = element.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) {
      return;
    }
    const style = view.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return;
    }
    if (tag === 'text') {
      handleText(element);
      return;
    }
    if (tag === 'g' || tag === 'svg' || tag === 'a') {
      for (const child of Array.from(element.children)) {
        walk(child);
      }
      return;
    }
    const matrix = matrixOf(element);
    if (matrix === null) {
      return;
    }
    const paintStyle = paint(element);
    const opacity = paintStyle.opacity;
    if (opacity <= 0.02) {
      return;
    }

    if (tag === 'path') {
      drawSubPaths(parsePathData(element.getAttribute('d') ?? ''), matrix, paintStyle);
      return;
    }
    if (tag === 'circle' || tag === 'ellipse') {
      const cx = attrNumber(element, 'cx');
      const cy = attrNumber(element, 'cy');
      const rx = tag === 'circle' ? attrNumber(element, 'r') : attrNumber(element, 'rx');
      const ry = tag === 'circle' ? attrNumber(element, 'r') : attrNumber(element, 'ry');
      if (rx <= 0 || ry <= 0) {
        return;
      }
      drawSubPaths([ellipsePoints(matrix, cx, cy, rx, ry)], matrix, paintStyle);
      return;
    }
    if (tag === 'rect') {
      const x = attrNumber(element, 'x');
      const y = attrNumber(element, 'y');
      const w = attrNumber(element, 'width');
      const h = attrNumber(element, 'height');
      if (w <= 0 || h <= 0) {
        return;
      }
      drawSubPaths([rectPoints(matrix, x, y, w, h)], matrix, paintStyle);
      return;
    }
    if (tag === 'line') {
      const start: [number, number] = [attrNumber(element, 'x1'), attrNumber(element, 'y1')];
      const end: [number, number] = [attrNumber(element, 'x2'), attrNumber(element, 'y2')];
      drawSubPaths([{ points: [start, end], closed: false }], matrix, paintStyle);
      return;
    }
    if (tag === 'polygon' || tag === 'polyline') {
      drawSubPaths(
        [{ points: parsePoints(element), closed: tag === 'polygon' }],
        matrix,
        paintStyle,
      );
    }
  };

  for (const child of Array.from(svg.children)) {
    walk(child);
  }

  return doc.save();
}

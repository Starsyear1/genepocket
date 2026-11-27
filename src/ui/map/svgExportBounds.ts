/**
 * 图谱导出外框：取当前缩放 / 平移后的实际内容包围盒（不再固定为屏幕视口）。
 * 环图的内容组带 data-map-content 标记，getBBox() 得到局部包围盒，
 * 再用 getCTM() 变换到 SVG 视口坐标，即为“缩放后的形状”。
 */

export interface SvgContentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PADDING = 10;

export function svgContentBounds(svg: SVGSVGElement, padding: number = PADDING): SvgContentBounds {
  const fallback = (): SvgContentBounds => {
    const rect = svg.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    return { x: 0, y: 0, width, height };
  };

  const target = svg.querySelector<SVGGraphicsElement>('[data-map-content="1"]');
  if (target === null || typeof target.getBBox !== 'function') {
    return fallback();
  }

  let box: DOMRect;
  try {
    box = target.getBBox();
  } catch {
    return fallback();
  }
  if (!Number.isFinite(box.width) || !Number.isFinite(box.height) || box.width <= 0 || box.height <= 0) {
    return fallback();
  }

  const ctm = target.getCTM();
  const a = ctm?.a ?? 1;
  const b = ctm?.b ?? 0;
  const c = ctm?.c ?? 0;
  const d = ctm?.d ?? 0;
  const e = ctm?.e ?? 0;
  const f = ctm?.f ?? 0;
  const corners: Array<[number, number]> = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [px, py] of corners) {
    const x = a * px + c * py + e;
    const y = b * px + d * py + f;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return fallback();
  }
  return {
    x: minX - padding,
    y: minY - padding,
    width: width + padding * 2,
    height: height + padding * 2,
  };
}

/**
 * 图谱 PDF 的打印页面（A4 竖版）。
 *
 * 版式与用户提供的 pET-28a PDF 模板一致：
 * - A4 竖版（595.28 × 841.89 pt），白底；
 * - 图谱放在页面上部，宽度固定为 500 pt、水平居中，顶部留 41 pt；
 * - 下方保留空白，不铺底色。
 *
 * SVG 使用 viewBox + preserveAspectRatio，等比缩放到固定区域，
 * 保证矢量线条不被裁切。
 */
import type { SvgContentBounds } from './svgExportBounds';

const A4_W = 595.28;
const A4_H = 841.89;
const MAP_W = 500;
const MAP_TOP = 41;
const MAP_BOTTOM = 40;

export function buildMapPdfHtml(clone: SVGSVGElement, bounds: SvgContentBounds): string {
  const aspect = bounds.height / Math.max(1, bounds.width);
  let width = MAP_W;
  let height = width * aspect;
  const maxHeight = A4_H - MAP_TOP - MAP_BOTTOM;
  if (height > maxHeight) {
    height = maxHeight;
    width = height / Math.max(0.0001, aspect);
  }
  const left = (A4_W - width) / 2;

  const svg = clone.cloneNode(true) as SVGSVGElement;
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute(
    'viewBox',
    `${bounds.x.toFixed(2)} ${bounds.y.toFixed(2)} ${bounds.width.toFixed(2)} ${bounds.height.toFixed(2)}`,
  );
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.removeAttribute('role');
  const markup = new XMLSerializer().serializeToString(svg);

  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<style>' +
    '@page{size:A4 portrait;margin:0}' +
    'html,body{margin:0;padding:0;background:#fff}' +
    '.sheet{position:relative;width:' + A4_W + 'pt;height:' + A4_H + 'pt;overflow:hidden;background:#fff}' +
    '.map{position:absolute;left:' + left.toFixed(2) + 'pt;top:' + MAP_TOP + 'pt;width:' +
    width.toFixed(2) + 'pt;height:' + height.toFixed(2) + 'pt}' +
    '.map svg{display:block;width:100%;height:100%}' +
    '</style></head><body><div class="sheet"><div class="map">' +
    markup +
    '</div></div></body></html>'
  );
}

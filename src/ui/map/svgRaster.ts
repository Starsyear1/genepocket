/**
 * SVG 位图化：PNG 导出与 PPT 预览图共用。
 * 直接用浏览器自己的 SVG 渲染器绘制，保证与屏幕逐像素一致。
 */
import type { SvgContentBounds } from './svgExportBounds';

/** 按给定像素密度把 <svg> 画到 canvas（ratio 缺省取 2–3 倍设备像素比） */
export async function rasterizeSvg(
  svg: SVGSVGElement,
  background: string,
  bounds: SvgContentBounds,
  ratioOverride?: number,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute(
    'viewBox',
    `${bounds.x.toFixed(2)} ${bounds.y.toFixed(2)} ${bounds.width.toFixed(2)} ${bounds.height.toFixed(2)}`,
  );
  clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const markup = new XMLSerializer().serializeToString(clone);
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('SVG image load failed'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  });
  const ratio = ratioOverride ?? Math.min(3, Math.max(2, window.devicePixelRatio || 2));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('canvas unsupported');
  }
  if (background !== 'transparent') {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, width, height };
}

/** canvas → PNG 字节 */
export function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) {
          reject(new Error('encode failed'));
          return;
        }
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      'image/png',
    );
  });
}

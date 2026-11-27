/**
 * 矢量 PDF 公共工具：按需加载 pdf-lib，并内嵌 Noto Sans SC 子集字体。
 *
 * 注意：pdf-lib 自带的 CJK 子集化（subset: true）会丢失中文字形，
 * 因此这里嵌入「预先用 fonttools 子集化好的 TTF」且关闭二次子集化，
 * 保证中文在 PDF 里既能正常显示、又是可选中/可编辑的真实文本。
 */
import fontUrl from '../assets/fonts/NotoSansSC-Regular-subset.ttf?url';
import monoUrl from '../assets/fonts/Inconsolata-Regular.ttf?url';
import type { PDFDocument, PDFFont } from 'pdf-lib';

type PdfLib = typeof import('pdf-lib');

let kitPromise: Promise<{ lib: PdfLib; fontkit: unknown }> | null = null;
let fontPromise: Promise<ArrayBuffer> | null = null;
let monoPromise: Promise<ArrayBuffer> | null = null;

function loadFont(url: string): Promise<ArrayBuffer> {
  return fetch(url).then((response) => {
    if (!response.ok) {
      throw new Error('font fetch failed');
    }
    return response.arrayBuffer();
  });
}

/**
 * 创建一份已注册字体、可立即绘制的 PDF 文档。
 * options.mono = true 时额外嵌入 Inconsolata（序列导出用，0.5em 等宽）。
 */
export async function createVectorPdf(options: { mono?: boolean } = {}): Promise<{
  lib: PdfLib;
  doc: PDFDocument;
  font: PDFFont;
  mono: PDFFont | null;
}> {
  kitPromise ??= Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')]).then(
    ([lib, kit]) => ({
      lib,
      fontkit: (kit as unknown as { default?: unknown }).default ?? kit,
    }),
  );
  const { lib, fontkit } = await kitPromise;
  fontPromise ??= loadFont(fontUrl);
  const doc = await lib.PDFDocument.create();
  // fontkit 的类型与 pdf-lib 内部声明不完全一致，这里只做运行时注册
  (doc as unknown as { registerFontkit(value: unknown): void }).registerFontkit(fontkit);
  const font = await doc.embedFont(await fontPromise, { subset: false });
  let mono: PDFFont | null = null;
  if (options.mono === true) {
    monoPromise ??= loadFont(monoUrl);
    mono = await doc.embedFont(await monoPromise, { subset: false });
  }
  return { lib, doc, font, mono };
}

/** 按可用宽度截断文本（超出时加省略号） */
export function fitText(
  font: PDFFont,
  text: string,
  size: number,
  maxWidth: number,
): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) {
    return text;
  }
  let current = text;
  while (current.length > 1 && font.widthOfTextAtSize(`${current}…`, size) > maxWidth) {
    current = current.slice(0, -1);
  }
  return `${current}…`;
}

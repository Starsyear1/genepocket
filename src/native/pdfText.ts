/**
 * PDF 文本提取（内切酶说明书导入用）。
 *
 * - 使用 pdfjs-dist 的 legacy 构建（Android WebView 兼容性最好）
 * - worker 通过 Vite 的 ?url 资源导入，随 APK 一起打包，离线可用
 * - 只取文本层；扫描版 PDF（纯图片）会得到空串，界面会提示改用手动粘贴
 * - 最多读取 12 页，避免超大说明书卡顿
 */

interface PdfTextItem {
  str?: string;
}

interface PdfPage {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
}

interface PdfDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPage>;
}

interface PdfJsModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: Record<string, unknown>): { promise: Promise<PdfDocument> };
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJsModule;
  if (pdfjs.GlobalWorkerOptions.workerSrc.length === 0) {
    const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')) as {
      default: string;
    };
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }
  // 复制到独立 ArrayBuffer：pdf.js 会 transfer 掉传入的 buffer
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const task = pdfjs.getDocument({
    data: copy,
    isEvalSupported: false,
    disableFontFace: true,
  });
  const doc = await task.promise;
  const pages = Math.min(doc.numPages, 12);
  const parts: string[] = [];
  for (let index = 1; index <= pages; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => (typeof item.str === 'string' ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length > 0) {
      parts.push(text);
    }
  }
  return parts.join('\n');
}

export default extractPdfText;

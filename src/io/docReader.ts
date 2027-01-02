/**
 * 通用文件读取：把任意常见办公 / 文本 / 压缩格式转成纯文本，交给 AI。
 *
 * 设计原则：
 * - 能解析的尽量解析成「带结构的文本」（段落、表格、每页标记）；
 * - 没有专用解析器的走兜底：先按 UTF-8 文本，再按旧版二进制抽可读字符串；
 * - 一律限制输出长度，超出部分给提示，避免一次撑爆上下文。
 */

import { strFromU8, unzipSync } from 'fflate';

/** 单次转换输出的字符上限 */
const MAX_CHARS = 24000;
/** 表格最多保留的行 / 列 */
const MAX_ROWS = 300;
const MAX_COLS = 30;
/** PDF 最多读的页数 */
const MAX_PDF_PAGES = 30;

export interface DocReadResult {
  /** 转出来的文本，空字符串表示没读出内容 */
  text: string;
  /** 给用户看的说明（截断、格式降级、扫描件等） */
  note?: string;
}

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'jsonl',
  'xml',
  'html',
  'htm',
  'yaml',
  'yml',
  'ini',
  'log',
  'srt',
  'tex',
  'py',
  'js',
  'ts',
  'java',
  'c',
  'cpp',
  'h',
  'r',
  'm',
  'sh',
  'sql',
]);

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

function decodeText(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return text.replace(/^\uFEFF/, '');
}

function clip(text: string, notePrefix: string): DocReadResult {
  if (text.length <= MAX_CHARS) {
    return { text };
  }
  return {
    text: text.slice(0, MAX_CHARS),
    note: `${notePrefix}内容较长，只取前 ${MAX_CHARS} 个字符。`,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function collectTagText(fragment: string, tag: string): string {
  const out: string[] = [];
  for (const match of fragment.matchAll(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'),
  )) {
    out.push(decodeXmlEntities(match[1] ?? ''));
  }
  return out.join('');
}

/** .docx：zip 里的 word/document.xml，按顺序取段落与表格 */
function readDocx(bytes: Uint8Array): DocReadResult {
  const files = unzipSync(bytes);
  const xmlBytes = files['word/document.xml'];
  if (xmlBytes === undefined) {
    return { text: '', note: '不是有效的 .docx（缺少 word/document.xml）。' };
  }
  const xml = strFromU8(xmlBytes);
  const lines: string[] = [];
  for (const block of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g)) {
    const chunk = block[0];
    if (chunk.startsWith('<w:tbl')) {
      for (const row of chunk.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)) {
        const cells: string[] = [];
        for (const cell of row[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)) {
          cells.push(collectTagText(cell[0], 'w:t').trim());
        }
        if (cells.some((cell) => cell !== '')) {
          lines.push(`| ${cells.join(' | ')} |`);
        }
      }
      lines.push('');
    } else {
      const text = collectTagText(chunk, 'w:t').trim();
      if (text !== '') {
        lines.push(text);
      }
    }
  }
  return clip(lines.join('\n'), '文档');
}

/** .pptx：zip 里的 ppt/slides/slideN.xml，按页取文本 */
function readPptx(bytes: Uint8Array): DocReadResult {
  const files = unzipSync(bytes);
  const slides = Object.keys(files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => Number(a.replace(/\D+/g, '')) - Number(b.replace(/\D+/g, '')));
  const out: string[] = [];
  for (const [index, path] of slides.entries()) {
    const xml = strFromU8(files[path] as Uint8Array);
    const texts = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((m) =>
      (m[1] ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim(),
    );
    const body = texts.filter((text) => text !== '').join('\n');
    out.push(`[第 ${index + 1} 页]\n${body}`);
  }
  return clip(out.join('\n\n'), '演示文稿');
}

/** .xlsx / .xlsm / .xls / .ods：交给 SheetJS，逐表转 CSV */
async function readSpreadsheet(name: string, bytes: Uint8Array): Promise<DocReadResult> {
  const XLSX = await import('xlsx');
  const book = XLSX.read(bytes, { type: 'array' });
  const parts: string[] = [];
  for (const sheetName of book.SheetNames) {
    const sheet = book.Sheets[sheetName];
    if (sheet === undefined) {
      continue;
    }
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, blankrows: false, raw: false });
    const rows = matrix.slice(0, MAX_ROWS).map((row) => {
      const cells = (Array.isArray(row) ? row : []).slice(0, MAX_COLS).map((cell) => String(cell ?? ''));
      return cells.join('\t');
    });
    parts.push(`【工作表：${sheetName}】\n${rows.join('\n')}`);
    if (matrix.length > MAX_ROWS) {
      parts.push(`（该表共 ${matrix.length} 行，只取前 ${MAX_ROWS} 行）`);
    }
  }
  return clip(parts.join('\n\n'), `表格「${name}」`);
}

/** PDF：取文字层；取不到的页提示可能是扫描件 */
async function readPdf(bytes: Uint8Array): Promise<DocReadResult> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false });
  const doc = await task.promise;
  const out: string[] = [];
  const emptyPages: number[] = [];
  const total = Math.min(doc.numPages, MAX_PDF_PAGES);
  for (let pageNo = 1; pageNo <= total; pageNo += 1) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text === '') {
      emptyPages.push(pageNo);
    }
    out.push(`[第 ${pageNo} 页]\n${text}`);
  }
  const joined = clip(out.join('\n\n'), 'PDF ');
  const notes: string[] = [];
  if (joined.note !== undefined) {
    notes.push(joined.note);
  }
  if (doc.numPages > MAX_PDF_PAGES) {
    notes.push(`共 ${doc.numPages} 页，只读前 ${MAX_PDF_PAGES} 页。`);
  }
  if (emptyPages.length > 0) {
    notes.push(
      `第 ${emptyPages.slice(0, 5).join('、')} 页没有文字层（可能是扫描件），这部分需要截图后发图，由 OCR 扩展识别。`,
    );
  }
  return { text: joined.text, note: notes.length === 0 ? undefined : notes.join(' ') };
}

/** .zip：列出条目，文本/可解析的子文件逐个读 */
async function readZip(name: string, bytes: Uint8Array): Promise<DocReadResult> {
  const files = unzipSync(bytes);
  const names = Object.keys(files).filter((path) => !path.endsWith('/'));
  const out: string[] = [`压缩包「${name}」共 ${names.length} 个文件：${names.slice(0, 30).join('、')}`];
  let used = 0;
  for (const path of names.slice(0, 20)) {
    if (used > MAX_CHARS / 2) {
      out.push('（剩余文件未展开，内容过多）');
      break;
    }
    const child = files[path] as Uint8Array;
    const ext = extensionOf(path);
    if (!TEXT_EXTENSIONS.has(ext) || child.length > 512 * 1024) {
      continue;
    }
    const text = decodeText(child).slice(0, 4000);
    used += text.length;
    out.push(`【${path}】\n${text}`);
  }
  return clip(out.join('\n\n'), '压缩包');
}

/** 旧版 .doc / .ppt 等 OLE 二进制：抽可读字符串兜底 */
function readLegacyBinary(bytes: Uint8Array): DocReadResult {
  const utf16: string[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = (bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8);
    if (code >= 0x4e00 && code <= 0x9fff) {
      utf16.push(String.fromCharCode(code));
    } else if (code === 0x20 || (code >= 0x30 && code <= 0x7a)) {
      utf16.push(String.fromCharCode(code));
    } else if (utf16.length > 0 && !utf16[utf16.length - 1]?.endsWith('\n')) {
      utf16.push('\n');
    }
  }
  const ascii: string[] = [];
  for (const byte of bytes) {
    ascii.push(byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '\n');
  }
  const candidates = [utf16.join(''), ascii.join('')]
    .map((text) => text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim())
    .sort((a, b) => b.length - a.length);
  const best = candidates[0] ?? '';
  if (best.length < 40) {
    return { text: '', note: '这是旧版二进制格式，没有可读文本；请另存为 .docx / .xlsx / .pptx 或 PDF 后再导入。' };
  }
  return clip(
    best,
    '旧版二进制格式只能粗略提取文字（格式、表格、图片都会丢失），建议另存为新格式再导入。',
  );
}

/**
 * 读取任意文件，返回可交给模型的文本。
 * 不认识的扩展名也照读：先按文本，再按二进制抽字符串。
 */
export async function readAnyDocument(name: string, bytes: Uint8Array): Promise<DocReadResult> {
  const ext = extensionOf(name);
  try {
    if (ext === 'docx') {
      return readDocx(bytes);
    }
    if (ext === 'pptx') {
      return readPptx(bytes);
    }
    if (ext === 'xlsx' || ext === 'xlsm' || ext === 'xls' || ext === 'ods') {
      return await readSpreadsheet(name, bytes);
    }
    if (ext === 'pdf') {
      return await readPdf(bytes);
    }
    if (ext === 'zip' || ext === 'epub' || ext === 'jar') {
      return await readZip(name, bytes);
    }
    if (ext === 'doc' || ext === 'ppt' || ext === 'xlt' || ext === 'dot') {
      return readLegacyBinary(bytes);
    }
    const text = decodeText(bytes);
    const printable = text.replace(/[^\P{C}\n\t]/gu, '');
    // 二进制文件按 UTF-8 硬解会产生大量控制字符，判断后走兜底
    if (printable.length < text.length * 0.6) {
      return readLegacyBinary(bytes);
    }
    if (text.trim() === '') {
      return { text: '', note: '文件看起来是空的，或内容无法解码为文本。' };
    }
    return clip(text, '文件');
  } catch (error) {
    return {
      text: '',
      note: `读取失败：${error instanceof Error ? error.message : String(error)}。可以另存为 .txt 后重试，或截图发图。`,
    };
  }
}

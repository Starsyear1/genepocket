/**
 * 常用酶列表 CSV（单列，一行一个酶名）。
 *
 * 导入：只读每行第一列；自动跳过表头（name / 酶名 / 常用酶 等）、空行和 # 注释，
 *       名称不区分大小写，匹配酶库后统一成规范写法；未收录的名称单独返回。
 * 导出：按名称排序，一行一个，带 CRLF，Excel 可直接编辑后再导入。
 */
import type { Enzyme } from '../types';

/** 识别为表头的首列文字（不区分大小写） */
const HEADER_WORDS = new Set([
  'name',
  'names',
  'enzyme',
  'enzymes',
  '名称',
  '酶名',
  '酶',
  '常用酶',
  '内切酶',
]);

export interface CommonEnzymeCsvResult {
  /** 酶库中存在的规范名称（去重） */
  names: string[];
  /** 不在酶库中的名称（去重，保留文件中的写法） */
  unknown: string[];
  /** 有效名称总数（names + unknown） */
  total: number;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 首行出现分隔符时按其切分；单列文件用逗号即可 */
function detectDelimiter(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  const counts: Array<[string, number]> = [
    [',', (line.match(/,/g) ?? []).length],
    ['\t', (line.match(/\t/g) ?? []).length],
    [';', (line.match(/;/g) ?? []).length],
  ];
  let best = ',';
  let max = 0;
  for (const [delimiter, count] of counts) {
    if (count > max) {
      best = delimiter;
      max = count;
    }
  }
  return best;
}

/** RFC 4180 子集：支持引号包裹、双引号转义、字段内换行 */
function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\n') {
      pushRow();
    } else if (ch === '\r') {
      // CRLF 的 CR 直接忽略；单独 CR 也按换行处理
      if (text[i + 1] !== '\n') {
        pushRow();
      }
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }
  return rows;
}

/**
 * 解析常用酶 CSV。
 * @param text 文件文本（可带 BOM）
 * @param enzymes 当前酶库（用于名称规范化与合法性校验）
 */
export function parseCommonEnzymeCsv(
  text: string,
  enzymes: readonly Enzyme[],
): CommonEnzymeCsvResult {
  const byUpper = new Map(enzymes.map((enzyme) => [enzyme.name.toUpperCase(), enzyme.name]));
  const names: string[] = [];
  const unknown: string[] = [];
  const seen = new Set<string>();

  for (const row of parseRows(stripBom(text), detectDelimiter(stripBom(text)))) {
    const first = (row[0] ?? '').trim();
    if (first.length === 0 || first.startsWith('#')) {
      continue;
    }
    const key = first.toUpperCase();
    if (HEADER_WORDS.has(key.toLowerCase()) || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const canonical = byUpper.get(key);
    if (canonical !== undefined) {
      names.push(canonical);
    } else {
      unknown.push(first);
    }
  }

  return { names, unknown, total: names.length + unknown.length };
}

function escapeField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** 生成常用酶 CSV（单列、无表头、按名称排序、CRLF） */
export function buildCommonEnzymeCsv(names: readonly string[]): string {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toUpperCase();
    if (name.length === 0 || seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(name);
  }
  unique.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return unique.map(escapeField).join('\r\n') + (unique.length > 0 ? '\r\n' : '');
}

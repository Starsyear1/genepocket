/**
 * 引物库 Excel / FASTA 导入导出。
 *
 * 兼容测序公司常见的两列格式（引物名称、引物序列），也兼容带表头的表格；
 * 一个工作簿可能有多个工作表（如擎科的「载体引物对应表」+「引物序列」），
 * 这里自动挑选真正包含「名称 + 序列」的工作表，而不是盲读第一个。
 * .xls / .xlsx 统一由 SheetJS 读取。
 */
import * as XLSX from 'xlsx';

import { getLanguage } from '../i18n';
import { formatPrimerLibraryDate, normalizePrimerSequence } from './primerLibrary';
import type { PrimerLibraryEntry } from '../types';

export interface ParsedPrimerRow {
  name: string;
  sequence: string;
}

/** 引物序列最短长度（低于该值的多半是引物名 / 编号，不是序列） */
const MIN_SEQUENCE_LENGTH = 8;
/** 无表头时，一列至少要有这么多条有效序列才被认作序列列 */
const MIN_SEQUENCE_ROWS = 3;

function isPrimerSequence(value: unknown): boolean {
  const sequence = normalizePrimerSequence(String(value ?? ''));
  return sequence.length >= MIN_SEQUENCE_LENGTH && sequence.length <= 80;
}

function cellText(value: unknown): string {
  return String(value ?? '').trim();
}

function collectRows(
  rows: unknown[][],
  nameIndex: number,
  sequenceIndex: number,
  start: number,
): ParsedPrimerRow[] {
  const out: ParsedPrimerRow[] = [];
  const seen = new Set<string>();
  for (let r = start; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const name = cellText(row[nameIndex]);
    const sequence = normalizePrimerSequence(cellText(row[sequenceIndex]));
    if (name === '' || sequence.length < MIN_SEQUENCE_LENGTH) {
      continue;
    }
    const key = `${name.toLowerCase()}|${sequence}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({ name, sequence });
  }
  return out;
}

/** 在前几行里找「引物名称 / 引物序列」表头 */
function detectHeader(
  rows: unknown[][],
): { nameIndex: number; sequenceIndex: number; start: number } | null {
  for (let r = 0; r < Math.min(10, rows.length); r += 1) {
    const cells = (rows[r] ?? []).map((cell) => cellText(cell).toLowerCase());
    const nameCol = cells.findIndex((cell) => /引物名称|名称|primer\s*name|name/.test(cell));
    const seqCol = cells.findIndex((cell) =>
      /引物序列|序列|primer\s*sequence|sequence|5.*3/.test(cell),
    );
    if (nameCol >= 0 && seqCol >= 0 && nameCol !== seqCol) {
      return { nameIndex: nameCol, sequenceIndex: seqCol, start: r + 1 };
    }
  }
  return null;
}

/** 无表头：按列内容找「序列列 + 名称列」 */
function detectByContent(rows: unknown[][]): { nameIndex: number; sequenceIndex: number } | null {
  let columnCount = 0;
  for (const row of rows) {
    columnCount = Math.max(columnCount, row.length);
  }
  columnCount = Math.min(columnCount, 20);
  let best: { nameIndex: number; sequenceIndex: number; count: number } | null = null;
  for (let seqCol = 0; seqCol < columnCount; seqCol += 1) {
    let nonEmpty = 0;
    let valid = 0;
    for (const row of rows) {
      const text = cellText(row[seqCol]);
      if (text === '') {
        continue;
      }
      nonEmpty += 1;
      if (isPrimerSequence(text)) {
        valid += 1;
      }
    }
    if (valid < MIN_SEQUENCE_ROWS || valid / nonEmpty < 0.5) {
      continue;
    }
    // 名称列：优先紧邻列，其次其它「大多不是序列」的列
    let nameCol = -1;
    let nameScore = -1;
    for (let col = 0; col < columnCount; col += 1) {
      if (col === seqCol) {
        continue;
      }
      let textCount = 0;
      let nameLike = 0;
      for (const row of rows) {
        const text = cellText(row[col]);
        if (text === '') {
          continue;
        }
        textCount += 1;
        if (!isPrimerSequence(text)) {
          nameLike += 1;
        }
      }
      if (textCount === 0 || nameLike / textCount < 0.5) {
        continue;
      }
      // 同样的名称数量时，优先左侧列（常见格式：名称在左、序列在右）
      const score = nameLike * 10 + (col < seqCol ? 1 : 0);
      if (score > nameScore) {
        nameScore = score;
        nameCol = col;
      }
    }
    if (nameCol < 0) {
      continue;
    }
    if (best === null || valid > best.count) {
      best = { nameIndex: nameCol, sequenceIndex: seqCol, count: valid };
    }
  }
  return best === null
    ? null
    : { nameIndex: best.nameIndex, sequenceIndex: best.sequenceIndex };
}

function parseSheet(rows: unknown[][]): ParsedPrimerRow[] {
  if (rows.length === 0) {
    return [];
  }
  const header = detectHeader(rows);
  if (header !== null) {
    return collectRows(rows, header.nameIndex, header.sequenceIndex, header.start);
  }
  const detected = detectByContent(rows);
  if (detected === null) {
    return [];
  }
  return collectRows(rows, detected.nameIndex, detected.sequenceIndex, 0);
}

/** 读取所有工作表，合并能识别出「名称 + 序列」的内容 */
export function parsePrimerWorkbook(data: ArrayBuffer | Uint8Array): ParsedPrimerRow[] {
  const workbook = XLSX.read(data, { type: 'array' });
  const out: ParsedPrimerRow[] = [];
  const seen = new Set<string>();
  let bestSheetRows: ParsedPrimerRow[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (sheet === undefined) {
      continue;
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    });
    const parsed = parseSheet(rows);
    if (parsed.length > bestSheetRows.length) {
      bestSheetRows = parsed;
    }
    // 多个工作表都带引物序列时一并收录；只有少量命中的多半是载体对应表，忽略
    if (parsed.length < MIN_SEQUENCE_ROWS) {
      continue;
    }
    for (const row of parsed) {
      const key = `${row.name.toLowerCase()}|${row.sequence}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push(row);
    }
  }
  // 只有单表命中时，上面已经收录；若完全没有达到阈值但确有内容，仍返回最佳表
  return out.length > 0 ? out : bestSheetRows;
}

/** 自定义引物库导出：序号 / 名称 / 序列 / 长度 / 创建日期 / 来源序列 */
export function buildPrimerLibraryXlsx(entries: readonly PrimerLibraryEntry[]): Uint8Array {
  const en = getLanguage() === 'en';
  const header = en
    ? ['No.', 'Primer name', "Primer sequence (5'-3')", 'Length', 'Created', 'Source sequence']
    : ['序号', '引物名称', "引物序列(5'-3')", '引物长度', '创建日期', '来源序列'];
  const body = entries.map((entry, index) => [
    index + 1,
    entry.name,
    entry.sequence,
    entry.sequence.length,
    formatPrimerLibraryDate(entry.createdAt),
    entry.sources.map((source) => source.docName).join('; '),
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
  sheet['!cols'] = [{ wch: 6 }, { wch: 24 }, { wch: 46 }, { wch: 10 }, { wch: 20 }, { wch: 40 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Primer library');
  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

/** FASTA：只导出名称和序列 */
export function buildPrimerLibraryFasta(
  entries: readonly PrimerLibraryEntry[],
  lineWidth = 60,
): string {
  const raw = Math.round(lineWidth);
  const width = raw <= 0 ? 0 : Math.max(10, Math.min(200, raw));
  const lines: string[] = [];
  for (const entry of entries) {
    lines.push(`>${entry.name}`);
    if (width === 0) {
      lines.push(entry.sequence);
      continue;
    }
    for (let i = 0; i < entry.sequence.length; i += width) {
      lines.push(entry.sequence.slice(i, i + width));
    }
  }
  return `${lines.join('\n')}\n`;
}

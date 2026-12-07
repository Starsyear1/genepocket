/**
 * 引物库文件选择与导出（Excel / FASTA）。
 */
import { buildPrimerLibraryFasta, buildPrimerLibraryXlsx, parsePrimerWorkbook } from '../core/primerExcel';
import { gpT } from '../i18n/gp';
import { pickNativeFiles, pickedFileBytes } from '../native/fileTools';
import { shareBinaryFile } from '../native/share';
import type { PrimerLibraryEntry } from '../types';

function pickWebWorkbook(): Promise<{ name: string; bytes: Uint8Array } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
    let settled = false;
    const finish = (value: { name: string; bytes: Uint8Array } | null): void => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    input.addEventListener('cancel', () => finish(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        finish(null);
        return;
      }
      void file
        .arrayBuffer()
        .then((buffer) => finish({ name: file.name, bytes: new Uint8Array(buffer) }))
        .catch(() => finish(null));
    });
    input.click();
  });
}

/** 选择一个 .xls / .xlsx 并解析成「名称 + 序列」 */
export async function pickPrimerWorkbook(): Promise<{
  fileName: string;
  rows: Array<{ name: string; sequence: string }>;
} | null> {
  let picked: { name: string; bytes: Uint8Array } | null = null;
  const native = await pickNativeFiles();
  if (native !== null) {
    if (native.length === 0) {
      return null;
    }
    picked = { name: native[0].name, bytes: pickedFileBytes(native[0]) };
  } else {
    picked = await pickWebWorkbook();
  }
  if (picked === null) {
    return null;
  }
  const rows = parsePrimerWorkbook(picked.bytes);
  return { fileName: picked.name, rows };
}

function stamp(): string {
  const d = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}`;
}

export async function exportPrimerLibraryExcel(
  entries: readonly PrimerLibraryEntry[],
): Promise<string> {
  const bytes = buildPrimerLibraryXlsx(entries);
  const name = `primer-library-${stamp()}.xlsx`;
  await shareBinaryFile(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    name,
    { text: gpT('gp.primerLib.exportExcel', '引物库 Excel', 'Primer library Excel') },
  );
  return name;
}

export async function exportPrimerLibraryFasta(
  entries: readonly PrimerLibraryEntry[],
  lineWidth = 60,
): Promise<string> {
  const text = buildPrimerLibraryFasta(entries, lineWidth);
  const name = `primer-library-${stamp()}.fasta`;
  await shareBinaryFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), name, {
    text: gpT('gp.primerLib.exportFasta', '引物库 FASTA', 'Primer library FASTA'),
  });
  return name;
}

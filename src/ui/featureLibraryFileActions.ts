/**
 * 自动注释标签库文件导出（Excel / FASTA）。
 */
import {
  buildFeatureLibraryFasta,
  buildFeatureLibraryXlsx,
  type FeatureLibraryExportEntry,
} from '../core/featureLibraryExcel';
import { gpT } from '../i18n/gp';
import { shareBinaryFile } from '../native/share';

function stamp(): string {
  const d = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}`;
}

export async function exportFeatureLibraryExcel(
  entries: readonly FeatureLibraryExportEntry[],
): Promise<string> {
  const bytes = buildFeatureLibraryXlsx(entries);
  const name = `feature-library-${stamp()}.xlsx`;
  await shareBinaryFile(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    name,
    { text: gpT('gp.autoLib.exportExcel', '自动注释标签库 Excel', 'Auto-annotation tag library Excel') },
  );
  return name;
}

export async function exportFeatureLibraryFasta(
  entries: readonly FeatureLibraryExportEntry[],
  lineWidth = 60,
): Promise<string> {
  const text = buildFeatureLibraryFasta(entries, lineWidth);
  const name = `feature-library-${stamp()}.fasta`;
  await shareBinaryFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), name, {
    text: gpT('gp.autoLib.exportFasta', '自动注释标签库 FASTA', 'Auto-annotation tag library FASTA'),
  });
  return name;
}

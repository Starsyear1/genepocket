/**
 * 标注表文件导出（Excel / FASTA）。
 */
import { buildFeatureTableFasta, buildFeatureTableXlsx } from '../core/featureTableExport';
import { gpT } from '../i18n/gp';
import { shareBinaryFile } from '../native/share';
import type { Feature, SequenceDoc } from '../types';

function stamp(): string {
  const d = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}`;
}

export async function exportFeatureTableExcel(
  doc: SequenceDoc,
  features: readonly Feature[],
): Promise<string> {
  const bytes = buildFeatureTableXlsx(doc, features);
  const name = `annotations-${stamp()}.xlsx`;
  await shareBinaryFile(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    name,
    { text: gpT('gp.auto.exportExcel', '标注表 Excel', 'Annotations Excel') },
  );
  return name;
}

export async function exportFeatureTableFasta(
  doc: SequenceDoc,
  features: readonly Feature[],
  lineWidth: number,
): Promise<string> {
  const text = buildFeatureTableFasta(doc, features, lineWidth);
  const name = `annotations-${stamp()}.fasta`;
  await shareBinaryFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), name, {
    text: gpT('gp.auto.exportFasta', '标注表 FASTA', 'Annotations FASTA'),
  });
  return name;
}

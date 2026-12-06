/**
 * 序列导出：Letter 竖版矢量 PDF / 16:9 PPT。
 *
 * 版式沿用 GenePocket 序列页：107bp/行、双链碱基、每 10bp 刻度、注释箭头条、
 * 酶切位点与名称、甲基化 / 着色、氨基酸 chip、品牌蓝页眉与分隔线。
 * PDF 里的所有文字都是真实文本（内嵌 Inconsolata + Noto Sans SC），可编辑。
 */
import { createVectorPdf } from '../core/pdfVector';
import { shareBinaryFile } from '../native/share';
import type { SequenceDoc } from '../types';
import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import { buildSequencePptx } from './pptx';
import { buildSequenceExportModel } from './sequenceExportModel';
import {
  buildSequencePlan,
  pdfPlanOptions,
  pptPlanOptions,
  type SeqPlan,
  type SeqPlanItem,
} from './sequencePlan';

export type SequenceDocumentFormat = 'pdf' | 'pptx';

function hexColor(lib: typeof import('pdf-lib'), hex: string): RGB {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value.padEnd(6, '0');
  return lib.rgb(
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  );
}

/** 把共享布局计划渲染成矢量 PDF */
async function renderPdf(plan: SeqPlan): Promise<Uint8Array> {
  const { lib, doc, font, mono } = await createVectorPdf({ mono: true });
  const monoFont: PDFFont = mono ?? font;

  for (const pageData of plan.pages) {
    const page = doc.addPage([plan.pageW, plan.pageH]);
    for (const item of pageData.items) {
      drawItem(page, item, plan.pageH, lib, font, monoFont);
    }
  }

  doc.setTitle(plan.title);
  doc.setAuthor('GenePocket');
  doc.setCreator('GenePocket');
  return doc.save();
}

function drawItem(
  page: PDFPage,
  item: SeqPlanItem,
  pageH: number,
  lib: typeof import('pdf-lib'),
  sans: PDFFont,
  mono: PDFFont,
): void {
  if (item.kind === 'text') {
    const size = Math.max(0.5, item.size);
    page.drawText(item.text, {
      x: item.x,
      y: pageH - item.y,
      size,
      font: item.font === 'mono' ? mono : sans,
      color: hexColor(lib, item.color),
    });
    return;
  }
  if (item.kind === 'rect') {
    page.drawRectangle({
      x: item.x,
      y: pageH - item.y - item.h,
      width: Math.max(0.1, item.w),
      height: Math.max(0.1, item.h),
      color: item.fill === undefined ? undefined : hexColor(lib, item.fill),
      opacity: item.fillOpacity,
      borderColor: item.stroke === undefined ? undefined : hexColor(lib, item.stroke),
      borderWidth: item.strokeWidth,
      borderOpacity: item.strokeOpacity,
    });
    return;
  }
  if (item.kind === 'line') {
    page.drawLine({
      start: { x: item.x1, y: pageH - item.y1 },
      end: { x: item.x2, y: pageH - item.y2 },
      thickness: item.width,
      color: hexColor(lib, item.color),
      opacity: item.opacity,
    });
    return;
  }
  if (item.points.length === 0) {
    return;
  }
  const parts: string[] = [];
  item.points.forEach(([x, y], index) => {
    parts.push(`${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  });
  if (item.closed) {
    parts.push('Z');
  }
  page.drawSvgPath(parts.join(' '), {
    x: 0,
    y: pageH,
    scale: 1,
    color: item.fill === undefined ? undefined : hexColor(lib, item.fill),
    opacity: item.fill === undefined ? undefined : item.fillOpacity,
    borderColor: item.stroke === undefined ? undefined : hexColor(lib, item.stroke),
    borderOpacity: item.stroke === undefined ? undefined : item.strokeOpacity,
    borderWidth: item.strokeWidth,
  });
}

/** 生成 Letter 竖版、可编辑文本的多页 PDF */
export async function buildSequencePdf(doc: SequenceDoc): Promise<Uint8Array> {
  const model = await buildSequenceExportModel(doc);
  return renderPdf(buildSequencePlan(model, pdfPlanOptions()));
}

function shareName(doc: SequenceDoc, extension: string): string {
  const base = doc.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'sequence';
  return `${base}_sequence.${extension}`;
}

export async function exportSequenceDocument(
  doc: SequenceDoc,
  format: SequenceDocumentFormat,
): Promise<{ canceled: boolean; fileName: string }> {
  const text = `${doc.name} · ${doc.seqLength} bp`;
  const model = await buildSequenceExportModel(doc);
  if (format === 'pptx') {
    const bytes = buildSequencePptx(buildSequencePlan(model, pptPlanOptions()));
    const fileName = shareName(doc, 'pptx');
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    });
    const result = await shareBinaryFile(blob, fileName, { text });
    return { canceled: result.canceled === true, fileName };
  }
  const bytes = await renderPdf(buildSequencePlan(model, pdfPlanOptions()));
  const fileName = shareName(doc, 'pdf');
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const result = await shareBinaryFile(blob, fileName, { text });
  return { canceled: result.canceled === true, fileName };
}

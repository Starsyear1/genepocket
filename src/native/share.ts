/**
 * 导出与分享的唯一出口（ARCHITECTURE §8.3 / D6）。
 *
 * 规则：
 * - 导出永远生成新文件名（`<base>_edited.<ext>`，冲突再 `(2)`），绝不写回原记录
 * - 分享路径：Filesystem 写 Cache → Share.share(uri)；Cache 由系统自动清理
 * - Web 调试回落 Blob 下载 / navigator.share
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

import { sliceRange } from '../core/coords';
import { applyBaseCaseMode, reverseComplementKeepCase } from '../core/seq';
import { serializeFasta } from '../io/fasta';
import { serializeGenBank } from '../io/genbank';
import {
  baseNameOf,
  exportFileName,
  extensionForFormat,
  mimeForFormat,
} from '../io/naming';
import type { BaseCase, DocNotes, FileFormat, Range, SequenceDoc } from '../types';
import { wrapSequence, writeClipboard } from './clipboard';

export type ExportFormat = Extract<FileFormat, 'genbank' | 'fasta'>;

export interface ExportResult {
  fileName: string;
  uri: string | null;
  /** 用户在系统分享面板点了取消 */
  canceled?: boolean;
}

/** UTF-8 文本 → base64（Filesystem 只收 base64） */
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** 导出时按视图大小写克隆文档（不修改传入 doc） */
export function docWithBaseCase(doc: SequenceDoc, baseCase: BaseCase = 'original'): SequenceDoc {
  if (baseCase === 'original') {
    return doc;
  }
  return { ...doc, sequence: applyBaseCaseMode(doc.sequence, baseCase) };
}

/** 按格式序列化（导出用；不修改传入 doc） */
export function serializeDoc(
  doc: SequenceDoc,
  format: ExportFormat,
  lineWidth: 60 | 70,
  baseCase: BaseCase = 'original',
): string {
  const target = docWithBaseCase(doc, baseCase);
  return format === 'genbank'
    ? serializeGenBank(target, { lineWidth })
    : serializeFasta(target, { lineWidth });
}

/** 生成导出文件名（永远带 `_edited`，D6） */
export function makeExportName(doc: SequenceDoc, format: ExportFormat): string {
  return exportFileName({ name: doc.name }, format);
}

/**
 * 导出并唤起系统分享面板。
 * @returns 生成的文件名与（原生平台的）file:// URI
 */
export async function exportAndShare(
  doc: SequenceDoc,
  format: ExportFormat,
  opts: { lineWidth: 60 | 70; baseCase?: BaseCase } = { lineWidth: 60 },
): Promise<ExportResult> {
  const fileName = makeExportName(doc, format);
  const text = serializeDoc(doc, format, opts.lineWidth, opts.baseCase);

  if (!Capacitor.isNativePlatform()) {
    // Web：优先系统分享，其次下载
    const blob = new Blob([text], { type: mimeForFormat(format) });
    const url = URL.createObjectURL(blob);
    try {
      const nav = navigator as Navigator & {
        share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
      };
      if (typeof nav.share === 'function') {
        const file = new File([blob], fileName, { type: mimeForFormat(format) });
        await nav.share({ files: [file], title: fileName });
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
      }
    } finally {
      // 交给浏览器回收
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    return { fileName, uri: null };
  }

  const written = await Filesystem.writeFile({
    path: `exports/${fileName}`,
    data: utf8ToBase64(text),
    directory: Directory.Cache,
    recursive: true,
  });

  await Share.share({
    title: fileName,
    text: `${baseNameOf(doc.name)} · ${doc.seqLength} bp`,
    url: written.uri,
    dialogTitle: fileName,
  });

  return { fileName, uri: written.uri };
}

/** 二进制 Blob → base64（Filesystem 只收 base64） */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read blob failed'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * 导出二进制文件（图谱 PNG 等）并唤起系统分享面板。
 * 与 GenBank 导出走同一条路径：Cache 写文件 → Share.share(url)。
 */
export async function shareBinaryFile(
  blob: Blob,
  fileName: string,
  opts: { text?: string } = {},
): Promise<ExportResult> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob);
    try {
      const nav = navigator as Navigator & {
        share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
      };
      if (typeof nav.share === 'function') {
        try {
          await nav.share({ files: [new File([blob], fileName, { type: blob.type })], title: fileName });
        } catch (err) {
          // 浏览器分享面板点取消 → AbortError，不算导出失败
          if (err instanceof DOMException && err.name === 'AbortError') {
            return { fileName, uri: null, canceled: true };
          }
          throw err;
        }
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
      }
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    return { fileName, uri: null };
  }

  const written = await Filesystem.writeFile({
    path: `exports/${fileName}`,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({
      title: fileName,
      text: opts.text,
      url: written.uri,
      dialogTitle: fileName,
    });
  } catch (err) {
    // Android 分享面板点取消时插件 reject('Share canceled')
    if (/cancel/i.test(err instanceof Error ? err.message : String(err))) {
      return { fileName, uri: written.uri, canceled: true };
    }
    throw err;
  }
  return { fileName, uri: written.uri };
}

/** 仅写入 Cache 不分享（「保存到文件」时用） */
export async function writeExportToCache(
  doc: SequenceDoc,
  format: ExportFormat,
  opts: { lineWidth: 60 | 70; baseCase?: BaseCase } = { lineWidth: 60 },
): Promise<ExportResult> {
  const fileName = makeExportName(doc, format);
  const text = serializeDoc(doc, format, opts.lineWidth, opts.baseCase);
  if (!Capacitor.isNativePlatform()) {
    return { fileName, uri: null };
  }
  const written = await Filesystem.writeFile({
    path: `exports/${fileName}`,
    data: utf8ToBase64(text),
    directory: Directory.Cache,
    recursive: true,
  });
  return { fileName, uri: written.uri };
}

/**
 * 复制序列到剪贴板（内容与屏幕一致：1-based 坐标不参与，只有碱基）。
 * @returns 实际复制的文本（失败时也返回，便于 Toast 提示长度）
 */
export async function copySequenceToClipboard(
  doc: SequenceDoc,
  opts: {
    withLineBreaks: boolean;
    range?: Range | null;
    reverseComplement?: boolean;
    baseCase?: BaseCase;
  },
): Promise<string> {
  const raw =
    opts.range === undefined || opts.range === null
      ? doc.sequence
      : sliceRange(doc.sequence, opts.range, doc.topology);
  const oriented =
    opts.reverseComplement === true ? reverseComplementKeepCase(raw) : raw;
  // 复制内容 = 屏幕实际显示的大小写
  const styled = applyBaseCaseMode(oriented, opts.baseCase ?? 'original');
  const text = opts.withLineBreaks ? wrapSequence(styled, 60) : styled;
  await writeClipboard(text);
  return text;
}

/** 导出用的最小 doc（比对报告等场景可裁剪 notes） */
export function withNotes(doc: SequenceDoc, notes: DocNotes): SequenceDoc {
  return { ...doc, notes: { ...doc.notes, ...notes } };
}

/** 扩展名（UI 提示用） */
export function extensionOf(format: ExportFormat): string {
  return extensionForFormat(format);
}

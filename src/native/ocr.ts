/**
 * 图片文字识别（端侧 OCR）。
 *
 * 纯文本模型不能读图，这里在 Android 上用 ML Kit 把图片先转成文字，
 * 再当普通文本发给模型；浏览器没有原生能力时返回空结果，由调用方降级提示。
 * 图片不出设备，不需要联网。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface OcrPlugin {
  recognize(options: { dataUrl: string }): Promise<{ text: string }>;
}

const Ocr = registerPlugin<OcrPlugin>('Ocr');

/** 单张图片最多回给模型的字符数，避免一张截图撑爆上下文 */
const MAX_CHARS_PER_IMAGE = 4000;

export function isOcrAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

export interface OcrResult {
  /** 合并后的文字（多张图按顺序拼接） */
  text: string;
  /** 成功识别出文字的图片数 */
  used: number;
  /** 没有文字或识别失败的图片数 */
  failed: number;
}

/** 逐张识别；任何一张失败都不影响其它图片 */
export async function recognizeImages(dataUrls: readonly string[]): Promise<OcrResult> {
  if (!isOcrAvailable() || dataUrls.length === 0) {
    return { text: '', used: 0, failed: dataUrls.length };
  }
  const parts: string[] = [];
  let used = 0;
  let failed = 0;
  for (const [index, dataUrl] of dataUrls.entries()) {
    try {
      const { text } = await Ocr.recognize({ dataUrl });
      const clean = text.replace(/\n{3,}/g, '\n\n').trim();
      if (clean === '') {
        failed += 1;
        continue;
      }
      used += 1;
      const clipped =
        clean.length > MAX_CHARS_PER_IMAGE ? `${clean.slice(0, MAX_CHARS_PER_IMAGE)}…` : clean;
      parts.push(`图片 ${index + 1} 的 OCR 文字：\n${clipped}`);
    } catch {
      failed += 1;
    }
  }
  return { text: parts.join('\n\n'), used, failed };
}

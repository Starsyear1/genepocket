/**
 * 图片文字识别（端侧 OCR，可选扩展）。
 *
 * 主包不带 ML Kit（能省约 19 MB）。用户按需安装「GenePocket OCR 扩展」APK 后，
 * 这里的桥会把图片写到缓存目录、用 FileProvider 交给扩展识别，再把文字拿回来。
 * 扩展没装时静默返回空结果，由 AI 发送流程提示换视觉模型或去下载扩展。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface OcrBridgePlugin {
  status(): Promise<{ installed: boolean }>;
  recognize(options: { dataUrl: string }): Promise<{ text: string }>;
}

const OcrBridge = registerPlugin<OcrBridgePlugin>('OcrBridge');

/** 单张图片最多回给模型的字符数，避免一张截图撑爆上下文 */
const MAX_CHARS_PER_IMAGE = 4000;

/** OCR 扩展下载地址（GitHub Release 资产，随版本更新） */
export const OCR_EXTENSION_URL =
  'https://github.com/Starsyear1/genepocket/releases/latest/download/GenePocket-Ocr.apk';

export interface OcrResult {
  /** 合并后的文字（多张图按顺序拼接） */
  text: string;
  /** 成功识别出文字的图片数 */
  used: number;
  /** 没有文字或识别失败的图片数 */
  failed: number;
}

/** 扩展是否已安装（浏览器 / 未装都返回 false） */
export async function isOcrInstalled(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return false;
  }
  try {
    const status = await OcrBridge.status();
    return status.installed;
  } catch {
    return false;
  }
}

/** 在系统浏览器里打开扩展下载页 */
export function openOcrDownload(): void {
  window.open(OCR_EXTENSION_URL, '_system');
}

/** 逐张识别；任何一张失败都不影响其它图片 */
export async function recognizeImages(dataUrls: readonly string[]): Promise<OcrResult> {
  if (dataUrls.length === 0 || !(await isOcrInstalled())) {
    return { text: '', used: 0, failed: dataUrls.length };
  }
  const parts: string[] = [];
  let used = 0;
  let failed = 0;
  for (const [index, dataUrl] of dataUrls.entries()) {
    try {
      const { text } = await OcrBridge.recognize({ dataUrl });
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

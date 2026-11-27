/**
 * 原生 PDF 渲染（Android 系统 WebView 打印管线）。
 *
 * 为什么不在这里自己拼 PDF：图谱里的文字（Arial）、圆角、细线、弧线排布
 * 都依赖浏览器排版；交给同一个 WebView 引擎打印成 PDF，才能做到
 * 「PDF 与屏幕、与 PPT 完全一致」，且输出仍是矢量（路径 + 字形）。
 *
 * Android SDK 不允许应用直接驱动 WebView 的 PrintDocumentAdapter 写文件，
 * 因此由原生插件打开系统打印面板（A4、无边距、彩色），用户在面板里
 * 选择「另存为 PDF」即可。Web 调试环境没有该插件时返回 null，
 * 由调用方回退到本地矢量 PDF。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface PrintPdfResult {
  ok: boolean;
  mode?: string;
  reason?: string;
}

interface PrintPdfPlugin {
  printHtml(options: { html: string; name: string }): Promise<PrintPdfResult>;
}

const plugin = registerPlugin<PrintPdfPlugin>('PrintPdf');

/**
 * 原生平台：把 HTML（内嵌矢量 SVG）交给系统打印面板。
 * @returns 'system' 表示已打开系统打印；null 表示当前是 Web 环境
 */
export async function printSvgPdfNative(html: string, name: string): Promise<'system' | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  const result = await plugin.printHtml({ html, name });
  if (!result.ok) {
    throw new Error(result.reason ?? 'pdf print failed');
  }
  return 'system';
}

/**
 * 剪贴板（ARCHITECTURE §9.5）：Capacitor Clipboard 优先，Web 调试回落 navigator.clipboard。
 */
import { Clipboard } from '@capacitor/clipboard';

/** 写入纯文本；返回是否成功（失败只提示，不抛错到 UI） */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await Clipboard.write({ string: text });
    return true;
  } catch (err) {
    console.warn('[gp:clipboard] native write failed, fallback to web api', err);
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    console.warn('[gp:clipboard] navigator.clipboard failed', err);
  }
  return false;
}

/** 按显示宽度断行（导出/复制共用，避免在 UI 里拼字符串） */
export function wrapSequence(sequence: string, lineWidth: number): string {
  const width = Math.max(10, Math.floor(lineWidth));
  const lines: string[] = [];
  for (let i = 0; i < sequence.length; i += width) {
    lines.push(sequence.slice(i, i + width));
  }
  return lines.join('\n');
}

/** 复制序列：按“复制时保留换行”设置决定是否每 60 列换行 */
export function formatCopyText(sequence: string, withLineBreaks: boolean): string {
  return withLineBreaks ? wrapSequence(sequence, 60) : sequence;
}

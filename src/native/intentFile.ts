/**
 * 系统「用其他应用打开 / 分享到」入口的 TS 包装（ARCHITECTURE §9.3）。
 *
 * 原生侧 `cn.genepocket.app.IntentFilePlugin` 把 content:// 的字节一次性读出来，
 * 因此 Web 层拿到的永远是纯 base64，不需要再碰 content URI（也就不会过期）。
 *
 * 降级：插件未注册 / 读取失败 → `consumePendingImport()` 返回 null，
 * 导入仍可走「文件页 → 导入」的 <input type=file>（100% 可用）。
 */
import { registerPlugin } from '@capacitor/core';

export interface IntentFileResult {
  present: boolean;
  name?: string;
  mimeType?: string;
  size?: number;
  base64?: string;
  uri?: string;
  displayPath?: string;
}

export interface IntentFilePlugin {
  getPendingFile(): Promise<IntentFileResult>;
  clearPending(): Promise<void>;
}

export const IntentFile = registerPlugin<IntentFilePlugin>('IntentFile');

/** base64 → Uint8Array（分块解码，避免大文件 push 爆栈） */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 取出系统 pending 的导入文件（读后即清，避免重复导入）。
 * @returns null = 没有待处理文件或原生插件不可用
 */
export async function consumePendingImport(): Promise<{
  name: string;
  mime: string;
  bytes: Uint8Array;
  uri: string;
  displayPath: string;
} | null> {
  try {
    const pending = await IntentFile.getPendingFile();
    if (pending.present !== true || typeof pending.base64 !== 'string') {
      return null;
    }
    const bytes = base64ToBytes(pending.base64);
    // 立刻清空：把 content:// 的生命周期压到毫秒级（R6 对策）
    await IntentFile.clearPending();
    return {
      name: pending.name ?? 'imported',
      mime: pending.mimeType ?? 'application/octet-stream',
      bytes,
      uri: pending.uri ?? '',
      displayPath: pending.displayPath ?? '',
    };
  } catch (err) {
    console.warn('[gp:intentFile] plugin unavailable, use in-app import instead', err);
    return null;
  }
}

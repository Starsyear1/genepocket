/**
 * 供应商网页读取（混合方案）：
 * - Android：原生 SupplierWeb 插件打开应用内 WebView，读取 document.body.innerText
 * - Web / 失败：返回 null，由调用方退回「手动粘贴」或外链打开
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface SupplierWebPlugin {
  readPage: (options: { url: string }) => Promise<{
    ok: boolean;
    reason?: string;
    text?: string;
  }>;
}

const SupplierWeb = registerPlugin<SupplierWebPlugin>('SupplierWeb');

export function canReadSupplierPage(): boolean {
  return Capacitor.isNativePlatform();
}

export async function readSupplierPage(url: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }
  try {
    const result = await SupplierWeb.readPage({ url });
    return result.ok && typeof result.text === 'string' ? result.text : null;
  } catch {
    return null;
  }
}

/**
 * AI 对话的磁盘存储。
 *
 * 统一保存在 `Download/GenePocket/AI chat/conversations.json`：
 * - 用户可见，可直接用文件管理器备份或拷走；
 * - 卸载重装后文件仍在，首次启动直接读取，不再在私有目录与 Download 之间搬移；
 * - 每次保存覆盖同一文件，App 内删除对话也会立即反映到该文件。
 *
 * 说明：Android 不提供「卸载前执行代码」的可靠回调，因此保存在
 * 「每次变更防抖 600 ms」与「退到后台」两个时机执行。
 */
import { isNativeFileTools, readGenePocketFile, writeRealText } from '../native/fileTools';
import type { AiConversation } from './aiStore';

export interface AiConversationDisk {
  version: 1;
  updatedAt: number;
  activeId: string;
  conversations: AiConversation[];
}

/** Download 里的对话文件（相对 GenePocket 根） */
const CONVERSATIONS_REL = 'AI chat/conversations.json';
export const CONVERSATIONS_PATH =
  '/storage/emulated/0/Download/GenePocket/AI chat/conversations.json';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function serializeConversations(
  conversations: AiConversation[],
  activeId: string,
): string {
  const payload: AiConversationDisk = {
    version: 1,
    updatedAt: Date.now(),
    activeId,
    conversations,
  };
  return JSON.stringify(payload);
}

function parseDisk(text: string): AiConversationDisk | null {
  try {
    const parsed = JSON.parse(text) as Partial<AiConversationDisk>;
    if (!Array.isArray(parsed.conversations)) {
      return null;
    }
    const conversations = parsed.conversations.filter(
      (item): item is AiConversation =>
        item !== null &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        Array.isArray(item.messages),
    );
    if (conversations.length === 0) {
      return null;
    }
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : conversations[0].id,
      conversations,
    };
  } catch {
    return null;
  }
}

/** 读取 Download 里的对话文件 */
export async function loadConversations(): Promise<AiConversationDisk | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  const bytes = await readGenePocketFile(CONVERSATIONS_REL);
  if (bytes === null) {
    return null;
  }
  return parseDisk(decoder.decode(bytes));
}

/** 写入 Download 里的对话文件（覆盖） */
export async function saveConversations(text: string): Promise<boolean> {
  return writeRealText(CONVERSATIONS_PATH, text);
}

/** 导出单个对话到 Download/GenePocket/AI chat/，返回绝对路径 */
export async function writeExportFile(name: string, text: string): Promise<string | null> {
  const path = `/storage/emulated/0/Download/GenePocket/AI chat/${name}`;
  const ok = await writeRealText(path, text);
  return ok ? path : null;
}

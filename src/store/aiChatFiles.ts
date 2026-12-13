/**
 * AI 对话的磁盘存储（Android）。
 *
 * 两级存储：
 * 1. 私有主存储：Android/data/cn.genepocket.app/files/ai-chat/conversations.json
 *    - 用户与第三方文件管理器访问不到（Android 11+ 需 Root），App 实时读写；
 *    - 卸载 App 时随应用数据一起删除。
 * 2. Download 备份：Download/GenePocket/AI chat/conversations.json
 *    - 用户可见、卸载后仍在；重装后自动恢复到私有目录并删除备份（移动语义）。
 *
 * 说明：Android 不提供「卸载前执行代码」的可靠回调，因此备份在
 * 「退到后台 / 定时」时写入，保证卸载前磁盘上已有一份最新副本。
 */
import {
  deleteRealPath,
  isNativeFileTools,
  readAppFile,
  readGenePocketFile,
  saveAppBytes,
  writeRealText,
} from '../native/fileTools';
import type { AiConversation } from './aiStore';

export interface AiConversationDisk {
  version: 1;
  updatedAt: number;
  activeId: string;
  conversations: AiConversation[];
}

const PRIVATE_REL = 'ai-chat/conversations.json';
const PRIVATE_PATH_KEY = 'gp.ai.privatePath.v1';
/** 兜底路径：saveAppBytes 首次写入后会把真实路径记到 localStorage */
const PRIVATE_PATH_FALLBACK =
  '/storage/emulated/0/Android/data/cn.genepocket.app/files/ai-chat/conversations.json';

/** Download 里的备份（相对 GenePocket 根） */
const BACKUP_REL = 'AI chat/conversations.json';
export const BACKUP_PATH = '/storage/emulated/0/Download/GenePocket/AI chat/conversations.json';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function privatePath(): string {
  try {
    const stored = window.localStorage.getItem(PRIVATE_PATH_KEY);
    if (stored !== null && stored !== '') {
      return stored;
    }
  } catch {
    // 忽略隐私模式错误
  }
  return PRIVATE_PATH_FALLBACK;
}

function rememberPrivatePath(path: string): void {
  try {
    window.localStorage.setItem(PRIVATE_PATH_KEY, path);
  } catch {
    // 忽略
  }
}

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

/** 写入私有主存储（覆盖） */
export async function savePrivateConversations(text: string): Promise<boolean> {
  if (!isNativeFileTools()) {
    return false;
  }
  const result = await saveAppBytes(PRIVATE_REL, encoder.encode(text), true);
  if (result.ok && result.path !== undefined) {
    rememberPrivatePath(result.path);
  }
  return result.ok;
}

/** 读取私有主存储 */
export async function loadPrivateConversations(): Promise<AiConversationDisk | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  const bytes = await readAppFile(privatePath());
  if (bytes === null) {
    return null;
  }
  return parseDisk(decoder.decode(bytes));
}

/** 读取 Download 备份 */
export async function loadBackupConversations(): Promise<AiConversationDisk | null> {
  const bytes = await readGenePocketFile(BACKUP_REL);
  if (bytes === null) {
    return null;
  }
  return parseDisk(decoder.decode(bytes));
}

/** 写入 Download 备份 */
export async function writeBackupText(text: string): Promise<boolean> {
  return writeRealText(BACKUP_PATH, text);
}

/** 删除 Download 备份（恢复后「移动」进私有目录） */
export async function deleteBackupFile(): Promise<void> {
  await deleteRealPath(BACKUP_PATH);
}

/** 导出单个对话到 Download/GenePocket/AI chat/，返回绝对路径 */
export async function writeExportFile(name: string, text: string): Promise<string | null> {
  const path = `/storage/emulated/0/Download/GenePocket/AI chat/${name}`;
  const ok = await writeRealText(path, text);
  return ok ? path : null;
}

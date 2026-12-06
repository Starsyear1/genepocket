/**
 * 应用内回收站：删除的文件不立刻销毁，序列文本存进独立 IndexedDB，
 * 保留 10 天；期间可恢复，过期或手动「永久删除」才清理。
 *
 * 支持文件夹（v1.6.1）：
 * - 删除文件夹时，文件夹本身与其中的文件/子文件夹一起进入回收站（parentId 构成树）；
 * - 回收站里可以像文件管理器一样进入文件夹查看；
 * - 恢复按「删除时的名字路径 restorePath」逐级重建文件夹，不依赖已失效的 folderId，
 *   修复旧版恢复后文件错位、散落到根目录的问题。
 *
 * 为什么不用系统「最近删除」：Android 11+ 的 MediaStore.createTrashRequest
 * 只接受媒体文件且每次弹系统确认框，SAF 导入的 gb/fasta 不在覆盖范围。
 */
import { createStore, del, get, set, type UseStore } from 'idb-keyval';
import { create } from 'zustand';

import { serializeGenBank } from '../io/genbank';
import {
  copyToPublicFolder,
  deleteAppFile,
  deleteRealPath,
  isNativeFileTools,
  readAppFile,
  readGenePocketFile,
  saveAppBytes,
  toRelativePath,
} from '../native/fileTools';
import { folderNamePath, folderRealPath, useFolderStore } from './folderStore';
import { loadDocument } from './persist';

let trashDb: UseStore | null = null;

/** 延迟到真正读写时才打开 IndexedDB（SSR/单测环境没有 indexedDB） */
function db(): UseStore | null {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (trashDb === null) {
    trashDb = createStore('genepocket-trash', 'trash');
  }
  return trashDb;
}

const LIST_KEY = 'gp.trash.v1';
const RETENTION_DAYS = 10;
export const TRASH_RETENTION_DAYS = RETENTION_DAYS;

export type TrashKind = 'file' | 'folder';

export interface TrashEntry {
  id: string;
  /** 文件 / 文件夹（旧记录没有该字段，按文件处理） */
  kind: TrashKind;
  name: string;
  /** 回收站内的父文件夹条目；根级为 null */
  parentId: string | null;
  /** 删除时所在文件夹的名字路径（根 = []）；恢复时按它逐级重建 */
  restorePath: string[];
  /** 删除前的真实路径（在 GenePocket 内时用于恢复/永久删除） */
  realPath?: string | null;
  /** 已从 Download/GenePocket 迁移到 App 专属目录（Android/data/<包名>/files/trash/…）的路径 */
  movedPath?: string | null;
  deletedAt: number;
  size: number;
  /** 仅用于兼容 v1.6.0 及更早的旧记录 */
  folderId?: string | null;
}

interface TrashState {
  items: TrashEntry[];
  /** 把文档序列写入回收站（调用方随后再从文件库移除） */
  addFile: (
    docId: string,
    name: string,
    restorePath: string[],
    realPath?: string | null,
    parentId?: string | null,
  ) => Promise<string>;
  /** 新增一个文件夹条目（无文档文本；内容由子条目承载） */
  addFolder: (
    name: string,
    restorePath: string[],
    realPath?: string | null,
    parentId?: string | null,
  ) => Promise<string>;
  /** 读出序列文本（不删除记录） */
  read: (id: string) => Promise<string | null>;
  /** 恢复一条（文件夹会连同子树一起恢复），返回是否至少恢复了一项 */
  restore: (id: string) => Promise<boolean>;
  /** 永久删除一条（文件夹递归删除子树）；keepRealFile = true 时只清回收站记录、保留磁盘文件 */
  purge: (id: string, options?: { keepRealFile?: boolean }) => Promise<void>;
  /** 清理超过 10 天的条目，返回清理数量 */
  purgeExpired: () => Promise<number>;
  /** 某个回收站文件夹下的直接子项（id = null 时为根级） */
  childrenOf: (id: string | null) => TrashEntry[];
  /** 从根到该条目的完整路径（含自身），用于面包屑 */
  pathOf: (id: string) => TrashEntry[];
}

function newId(): string {
  return `trash-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * 回收站在 App 专属目录里的子目录：`trash/<yyyyMMdd>/<HHmmss>-<id6>`。
 * 每次删除独占一个子目录，天然区分删除时间；同名文件也不会互相覆盖。
 */
export function trashDirFor(date: Date, id: string): string {
  const day = `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
  const time = `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  return `trash/${day}/${time}-${id.slice(-6)}`;
}

/**
 * 把 Download/GenePocket 里的真实文件迁移到 Android/data/<包名>/files/trash/…：
 * 先复制到 App 专属目录，成功后再删源文件；任一步失败则回滚，返回 null（保留原文件）。
 */
async function moveIntoAppTrash(
  realPath: string,
  name: string,
  entryId: string,
): Promise<string | null> {
  if (!isNativeFileTools()) {
    return null;
  }
  const relative = toRelativePath(realPath);
  if (relative === null) {
    return null;
  }
  const bytes = await readGenePocketFile(relative);
  if (bytes === null) {
    return null;
  }
  const saved = await saveAppBytes(`${trashDirFor(new Date(), entryId)}/${name}`, bytes, true);
  if (!saved.ok || saved.path === undefined) {
    return null;
  }
  const removed = await deleteRealPath(realPath);
  if (!removed) {
    await deleteAppFile(saved.path);
    return null;
  }
  return saved.path;
}

function normalizeEntry(value: unknown): TrashEntry | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const entry = value as Partial<TrashEntry> & Record<string, unknown>;
  if (typeof entry.id !== 'string' || typeof entry.name !== 'string' || typeof entry.deletedAt !== 'number') {
    return null;
  }
  const kind: TrashKind = entry.kind === 'folder' ? 'folder' : 'file';
  const folderId = typeof entry.folderId === 'string' ? entry.folderId : null;
  let restorePath: string[];
  if (Array.isArray(entry.restorePath)) {
    restorePath = entry.restorePath.filter((part): part is string => typeof part === 'string');
  } else {
    // v1.6.0 旧记录只有 folderId：从当前文件夹树反推名字路径
    restorePath = folderId === null ? [] : folderNamePath(useFolderStore.getState().folders, folderId);
  }
  return {
    id: entry.id,
    kind,
    name: entry.name,
    parentId: typeof entry.parentId === 'string' ? entry.parentId : null,
    restorePath,
    realPath: typeof entry.realPath === 'string' ? entry.realPath : null,
    movedPath: typeof entry.movedPath === 'string' ? entry.movedPath : null,
    deletedAt: entry.deletedAt,
    size: typeof entry.size === 'number' ? entry.size : 0,
    folderId,
  };
}

function load(): TrashEntry[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(LIST_KEY);
    if (raw === null) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.map(normalizeEntry).filter((entry): entry is TrashEntry => entry !== null);
  } catch {
    return [];
  }
}

function save(items: TrashEntry[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LIST_KEY, JSON.stringify(items));
  } catch {
    // 忽略容量/隐私模式错误
  }
}

/** 子树 id（含自身） */
function collectSubtree(items: readonly TrashEntry[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i += 1) {
    const parent = out[i];
    for (const entry of items) {
      if (entry.parentId === parent && !out.includes(entry.id)) {
        out.push(entry.id);
      }
    }
  }
  return out;
}

/** 按「名字路径」逐级定位/创建文件夹，返回叶子文件夹 id（根 = null） */function ensureFolderByPath(path: readonly string[]): string | null {
  const store = useFolderStore.getState();
  let parentId: string | null = null;
  for (const name of path) {
    const found = useFolderStore
      .getState()
      .folders.find((folder) => folder.parentId === parentId && folder.name === name);
    parentId = found !== undefined ? found.id : store.createFolder(name, parentId).id;
  }
  return parentId;
}

export const useTrashStore = create<TrashState>((setState, getState) => ({
  items: load(),
  addFile: async (docId, name, restorePath, realPath, parentId) => {
    const doc = await loadDocument(docId);
    const text = doc === null ? '' : serializeGenBank(doc);
    const id = newId();
    const entry: TrashEntry = {
      id,
      kind: 'file',
      name,
      parentId: parentId ?? null,
      restorePath: [...restorePath],
      realPath: realPath ?? null,
      movedPath: null,
      deletedAt: Date.now(),
      size: text.length,
    };
    const store = db();
    if (store !== null) {
      await set(`item:${id}`, text, store);
    }
    // 文本已落库后再迁移磁盘文件：只有 GenePocket 内的文件才搬，
    // 搬到 Android/data/<包名>/files/trash/… 成功后清空 realPath（源目录不再占名）。
    if (typeof entry.realPath === 'string' && entry.realPath.length > 0) {
      try {
        const movedPath = await moveIntoAppTrash(entry.realPath, name, id);
        if (movedPath !== null) {
          entry.movedPath = movedPath;
          entry.realPath = null;
        }
      } catch {
        // 迁移失败：保持原状（源文件仍在，回收站文本照常可恢复）
      }
    }
    const items = [entry, ...getState().items];
    save(items);
    setState({ items });
    return id;
  },
  addFolder: async (name, restorePath, realPath, parentId) => {
    const entry: TrashEntry = {
      id: newId(),
      kind: 'folder',
      name,
      parentId: parentId ?? null,
      restorePath: [...restorePath],
      realPath: realPath ?? null,
      deletedAt: Date.now(),
      size: 0,
    };
    const items = [entry, ...getState().items];
    save(items);
    setState({ items });
    return entry.id;
  },
  read: async (id) => {
    const store = db();
    if (store === null) {
      return null;
    }
    try {
      const text = await get<string>(`item:${id}`, store);
      return typeof text === 'string' ? text : null;
    } catch {
      return null;
    }
  },
  restore: async (id) => {
    const items = getState().items;
    const target = items.find((entry) => entry.id === id);
    if (target === undefined) {
      return false;
    }
    // 先恢复文件夹（按路径深度从浅到深），再恢复文件
    const subtreeIds = collectSubtree(items, id);
    const subtree = items.filter((entry) => subtreeIds.includes(entry.id));
    const folderEntries = subtree
      .filter((entry) => entry.kind === 'folder')
      .sort((a, b) => a.restorePath.length - b.restorePath.length);
    for (const entry of folderEntries) {
      ensureFolderByPath([...entry.restorePath, entry.name]);
    }

    const { useDocStore } = await import('./docStore');
    const { realPathExists, writeRealText } = await import('../native/fileTools');
    let restoredAny = folderEntries.length > 0;
    for (const entry of subtree) {
      if (entry.kind !== 'file') {
        continue;
      }
      const text = await getState().read(entry.id);
      if (text === null) {
        continue;
      }
      const outcome = await useDocStore
        .getState()
        .importBytes(new TextEncoder().encode(text), entry.name, 'text/plain');
      if (outcome.kind !== 'doc') {
        continue;
      }
      const folderId = ensureFolderByPath(entry.restorePath);
      const dir = folderRealPath(useFolderStore.getState().folders, folderId);
      let sourcePath: string | null = null;
      // 优先把 App 回收站里的真实文件搬回原文件夹（保留原始字节）；
      // 搬回后删除 App 内的副本，避免同一条内容存两份。
      if (typeof entry.movedPath === 'string' && entry.movedPath.length > 0) {
        const bytes = await readAppFile(entry.movedPath);
        const relDir = toRelativePath(dir);
        if (bytes !== null && relDir !== null) {
          const written = await copyToPublicFolder(entry.name, bytes, 'text/plain', relDir);
          if (written.ok && written.path !== undefined) {
            sourcePath = written.path;
            await deleteAppFile(entry.movedPath);
          }
        }
      }
      if (
        sourcePath === null &&
        entry.realPath !== undefined &&
        entry.realPath !== null &&
        entry.realPath.length > 0
      ) {
        if (await realPathExists(entry.realPath)) {
          sourcePath = entry.realPath;
        } else {
          // 磁盘副本已丢失：把回收站文本写回原文件夹，保证恢复后文件管理器可见
          const targetPath = `${dir}/${entry.name}`;
          if (await writeRealText(targetPath, text)) {
            sourcePath = targetPath;
          }
        }
      }
      useFolderStore.getState().assignFile(outcome.doc.id, folderId, {
        sourcePath,
        sourceUri: null,
      });
      restoredAny = true;
    }
    // 恢复成功：清掉回收站记录但保留磁盘文件
    await getState().purge(id, { keepRealFile: true });
    return restoredAny;
  },
  purge: async (id, options) => {
    const items = getState().items;
    const ids = collectSubtree(items, id);
    const idSet = new Set(ids);
    // 只删「子树内最顶层」的真实路径：删除文件夹会递归覆盖子项，避免重复删除
    const topPaths = items
      .filter((entry) => idSet.has(entry.id))
      .filter((entry) => entry.parentId === null || !idSet.has(entry.parentId))
      .map((entry) => entry.realPath ?? null)
      .filter((path): path is string => path !== null && path.length > 0);
    // 已迁到 Android/data/<包名>/files/trash/… 的副本：顺序与 IndexedDB 文本一致地清掉
    const movedPaths = items
      .filter((entry) => idSet.has(entry.id))
      .map((entry) => entry.movedPath ?? null)
      .filter((path): path is string => path !== null && path.length > 0);
    if (options?.keepRealFile !== true) {
      // 文件可能已被重新导入并正在使用：此时不能物理删除
      const { useFolderStore } = await import('./folderStore');
      const placements = useFolderStore.getState().placements;
      const { deleteRealPath } = await import('../native/fileTools');
      for (const path of topPaths) {
        const inUse = Object.values(placements).some(
          (placement) => placement.sourcePath === path,
        );
        if (!inUse) {
          await deleteRealPath(path);
        }
      }
      for (const movedPath of movedPaths) {
        await deleteAppFile(movedPath);
      }
    }
    const store = db();
    for (const entryId of ids) {
      try {
        if (store !== null) {
          await del(`item:${entryId}`, store);
        }
      } catch {
        // 忽略：记录仍可从列表移除
      }
    }
    const next = getState().items.filter((entry) => !idSet.has(entry.id));
    save(next);
    setState({ items: next });
  },
  purgeExpired: async () => {
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const expired = getState().items.filter((entry) => entry.deletedAt < cutoff);
    const ids = new Set(expired.map((entry) => entry.id));
    // 子树中未过期的子项跟随父文件夹一起清理
    const roots = expired.filter(
      (entry) => entry.parentId === null || !ids.has(entry.parentId),
    );
    for (const entry of roots) {
      await getState().purge(entry.id);
    }
    return roots.length;
  },
  childrenOf: (id) =>
    getState()
      .items.filter((entry) => entry.parentId === id)
      .sort((a, b) => {
        if (a.kind !== b.kind) {
          return a.kind === 'folder' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      }),
  pathOf: (id) => {
    const byId = new Map(getState().items.map((entry) => [entry.id, entry]));
    const out: TrashEntry[] = [];
    let cursor = byId.get(id);
    let guard = 0;
    while (cursor !== undefined && guard < 100) {
      out.unshift(cursor);
      cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
      guard += 1;
    }
    return out;
  },
}));

export default useTrashStore;

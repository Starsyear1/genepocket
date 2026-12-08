/**
 * 文件库的文件夹 / 剪贴板 / 文件归属（localStorage 轻量持久化）。
 *
 * 文档本体仍在 IndexedDB（docStore），这里只存「文档 → 文件夹」映射与文件夹树，
 * 因此打开/重命名文档不会丢失归属。文件夹删除时由 FilesPage 负责递归删文档。
 */
import { create } from 'zustand';

import { getLanguage } from '../i18n';
import { GENEPOCKET_ROOT } from '../native/fileTools';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export interface FilePlacement {
  folderId: string | null;
  /** 原始文件在设备上的可读路径（/storage/emulated/0/Download/...） */
  sourcePath?: string | null;
  /** SAF/content URI，用于「删除原文件」 */
  sourceUri?: string | null;
}

export interface ClipboardItem {
  /** files = 文件页长按多选后的批量复制/剪切 */
  kind: 'file' | 'folder' | 'files';
  id: string;
  mode: 'copy' | 'cut';
  name: string;
  /** kind === 'files' 时的文件列表（id = docId） */
  files?: Array<{ id: string; name: string }>;
}

interface FolderState {
  folders: Folder[];
  placements: Record<string, FilePlacement>;
  currentFolderId: string | null;
  clipboard: ClipboardItem | null;
  createFolder: (name: string, parentId: string | null) => Folder;
  renameFolder: (id: string, name: string) => void;
  deleteFolderTree: (id: string) => void;
  moveFolder: (id: string, parentId: string | null) => boolean;
  setCurrentFolder: (id: string | null) => void;
  assignFile: (docId: string, folderId: string | null, extra?: Omit<FilePlacement, 'folderId'>) => void;
  removeFile: (docId: string) => void;
  setClipboard: (item: ClipboardItem | null) => void;
  reset: () => void;
}

const KEY = 'gp.fileLibrary.v1';

interface Persisted {
  folders: Folder[];
  placements: Record<string, FilePlacement>;
  currentFolderId: string | null;
}

function newId(): string {
  return `fld-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeFolder(value: unknown): Folder | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const f = value as Record<string, unknown>;
  if (typeof f.id !== 'string' || typeof f.name !== 'string') {
    return null;
  }
  return {
    id: f.id,
    name: f.name,
    parentId: typeof f.parentId === 'string' ? f.parentId : null,
    createdAt: typeof f.createdAt === 'number' ? f.createdAt : Date.now(),
  };
}

function load(): Persisted {
  const empty: Persisted = { folders: [], placements: {}, currentFolderId: null };
  if (typeof window === 'undefined') {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return empty;
    }
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    const folders = Array.isArray(parsed.folders)
      ? parsed.folders.map(normalizeFolder).filter((f): f is Folder => f !== null)
      : [];
    const placements =
      parsed.placements !== null &&
      typeof parsed.placements === 'object' &&
      !Array.isArray(parsed.placements)
        ? (parsed.placements as Record<string, FilePlacement>)
        : {};
    const currentFolderId =
      typeof parsed.currentFolderId === 'string' &&
      folders.some((f) => f.id === parsed.currentFolderId)
        ? parsed.currentFolderId
        : null;
    return { folders, placements, currentFolderId };
  } catch {
    return empty;
  }
}

function save(state: Persisted): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 容量满 / 隐私模式：忽略
  }
}

/** 文件夹路径（根目录 / A / B） */
export function folderPath(folders: readonly Folder[], id: string | null): string {
  const root = getLanguage() === 'en' ? 'Root' : '根目录';
  if (id === null) {
    return root;
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cursor = byId.get(id);
  let guard = 0;
  while (cursor !== undefined && guard < 100) {
    parts.unshift(cursor.name);
    cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
    guard += 1;
  }
  return [root, ...parts].join(' / ');
}

/** 文件夹相对 GenePocket 的路径（根目录 = ''） */
export function folderRelativePath(folders: readonly Folder[], id: string | null): string {
  if (id === null) {
    return '';
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cursor = byId.get(id);
  let guard = 0;
  while (cursor !== undefined && guard < 100) {
    parts.unshift(cursor.name);
    cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
    guard += 1;
  }
  return parts.join('/');
}

/** 文件夹的真实绝对路径（/storage/emulated/0/GenePocket/...） */
export function folderRealPath(folders: readonly Folder[], id: string | null): string {
  const rel = folderRelativePath(folders, id);
  return rel.length === 0 ? GENEPOCKET_ROOT : `${GENEPOCKET_ROOT}/${rel}`;
}

/** 文件夹的名字路径（根 = []）：回收站恢复按名字重建，避免 folderId 失效导致错位 */
export function folderNamePath(folders: readonly Folder[], id: string | null): string[] {
  if (id === null) {
    return [];
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cursor = byId.get(id);
  let guard = 0;
  while (cursor !== undefined && guard < 100) {
    parts.unshift(cursor.name);
    cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
    guard += 1;
  }
  return parts;
}

/** 某文件夹的整棵子树 id（含自身） */
export function folderSubtree(folders: readonly Folder[], id: string): string[] {
  const out = [id];
  let guard = 0;
  for (let i = 0; i < out.length && guard < 1000; i += 1) {
    const parent = out[i];
    for (const folder of folders) {
      if (folder.parentId === parent) {
        out.push(folder.id);
      }
    }
    guard += 1;
  }
  return out;
}

export const useFolderStore = create<FolderState>((set, get) => ({
  ...load(),
  clipboard: null,
  createFolder: (name, parentId) => {
    const trimmed = name.trim();
    const folder: Folder = {
      id: newId(),
      name: trimmed.length > 0 ? trimmed : getLanguage() === 'en' ? 'New folder' : '新建文件夹',
      parentId,
      createdAt: Date.now(),
    };
    set({ folders: [...get().folders, folder] });
    return folder;
  },
  renameFolder: (id, name) => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    set({
      folders: get().folders.map((folder) =>
        folder.id === id ? { ...folder, name: trimmed } : folder,
      ),
    });
  },
  deleteFolderTree: (id) => {
    const removeIds = new Set(folderSubtree(get().folders, id));
    const placements: Record<string, FilePlacement> = {};
    for (const [docId, placement] of Object.entries(get().placements)) {
      if (placement.folderId === null || !removeIds.has(placement.folderId)) {
        placements[docId] = placement;
      }
    }
    set({
      folders: get().folders.filter((folder) => !removeIds.has(folder.id)),
      placements,
      currentFolderId:
        get().currentFolderId !== null && removeIds.has(get().currentFolderId!)
          ? null
          : get().currentFolderId,
    });
  },
  moveFolder: (id, parentId) => {
    if (id === parentId) {
      return false;
    }
    const folders = get().folders;
    if (parentId !== null) {
      const targetParents = folderSubtree(folders, id);
      if (targetParents.includes(parentId)) {
        return false;
      }
    }
    set({
      folders: folders.map((folder) => (folder.id === id ? { ...folder, parentId } : folder)),
    });
    return true;
  },
  setCurrentFolder: (currentFolderId) => set({ currentFolderId }),
  assignFile: (docId, folderId, extra) =>
    set({
      placements: {
        ...get().placements,
        [docId]: {
          folderId,
          sourcePath: extra?.sourcePath ?? get().placements[docId]?.sourcePath ?? null,
          sourceUri: extra?.sourceUri ?? get().placements[docId]?.sourceUri ?? null,
        },
      },
    }),
  removeFile: (docId) => {
    const placements = { ...get().placements };
    delete placements[docId];
    set({ placements });
  },
  setClipboard: (clipboard) => set({ clipboard }),
  reset: () => set({ folders: [], placements: {}, currentFolderId: null, clipboard: null }),
}));

useFolderStore.subscribe((state) => {
  save({
    folders: state.folders,
    placements: state.placements,
    currentFolderId: state.currentFolderId,
  });
});

export default useFolderStore;

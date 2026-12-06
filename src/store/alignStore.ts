/**
 * 测序比对页会话（模板 + 读段 + 比对结果）。
 *
 * 目的：
 * 1. 切换到其他 Tab / 二级页时，比对页不会因为组件卸载而丢状态（含 AB1 峰图）；
 * 2. 每次比对完成后自动落盘为「测序记录」，下次进入或重启后仍在；
 * 3. 读段列表右侧的删除 / 清空即删除记录，由用户自主决定。
 *
 * 存储：IndexedDB `align:session`（单条记录，结构见 StoredAlignSession）。
 */
import { create } from 'zustand';

import type { Ab1Trace } from '../core/ab1';
import type { AlignResult, Topology } from '../types';
import { loadAlignSession, saveAlignSession } from './persist';

/** 比对模板快照（不依赖当前打开的文档） */
export interface AlignTemplateSource {
  name: string;
  sequence: string;
  topology: Topology;
}

/** 一条测序读段记录 */
export interface AlignReadItem {
  id: string;
  fileName: string;
  sequence: string;
  trace: Ab1Trace | null;
  result: AlignResult | null;
  status: 'idle' | 'ok' | 'nomatch';
}

interface StoredAlignSession {
  version: 1;
  templateOverride: AlignTemplateSource | null;
  /** 最近一次比对实际使用的模板快照（重启后即使没有当前文档也能看记录） */
  templateSnapshot: AlignTemplateSource | null;
  reads: AlignReadItem[];
  selectedId: string | null;
}

export interface AlignState {
  /** 是否已完成 IndexedDB 会话恢复 */
  hydrated: boolean;
  templateOverride: AlignTemplateSource | null;
  templateSnapshot: AlignTemplateSource | null;
  reads: AlignReadItem[];
  selectedId: string | null;
  hydrate: () => Promise<void>;
  setTemplateOverride: (template: AlignTemplateSource | null) => void;
  /** 记录本次比对真正使用的模板（自动保存用） */
  rememberTemplate: (template: AlignTemplateSource) => void;
  setReads: (next: AlignReadItem[] | ((current: AlignReadItem[]) => AlignReadItem[])) => void;
  setSelectedId: (id: string | null | ((current: string | null) => string | null)) => void;
  removeRead: (id: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isTemplate(value: unknown): value is AlignTemplateSource {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.name === 'string' &&
    typeof value.sequence === 'string' &&
    (value.topology === 'circular' || value.topology === 'linear')
  );
}

function isRead(value: unknown): value is AlignReadItem {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.fileName === 'string' &&
    typeof value.sequence === 'string' &&
    (value.trace === null || isRecord(value.trace)) &&
    (value.result === null || isRecord(value.result)) &&
    (value.status === 'idle' || value.status === 'ok' || value.status === 'nomatch')
  );
}

/** 读取时做最小校验，避免旧版/损坏数据把页面打挂 */
function parseStored(raw: unknown): StoredAlignSession | null {
  if (!isRecord(raw) || !Array.isArray(raw.reads)) {
    return null;
  }
  const templateOverride = raw.templateOverride ?? null;
  const templateSnapshot = raw.templateSnapshot ?? null;
  if (
    (templateOverride !== null && !isTemplate(templateOverride)) ||
    (templateSnapshot !== null && !isTemplate(templateSnapshot))
  ) {
    return null;
  }
  return {
    version: 1,
    templateOverride,
    templateSnapshot,
    reads: raw.reads.filter(isRead),
    selectedId: typeof raw.selectedId === 'string' ? raw.selectedId : null,
  };
}

/** 用户是否已经开始操作（避免异步恢复覆盖刚导入的读段） */
let touched = false;
let hydrating = false;

export const useAlignStore = create<AlignState>((set, get) => ({
  hydrated: false,
  templateOverride: null,
  templateSnapshot: null,
  reads: [],
  selectedId: null,

  hydrate: async () => {
    if (get().hydrated || hydrating) {
      return;
    }
    hydrating = true;
    try {
      const raw = await loadAlignSession<unknown>();
      const stored = parseStored(raw);
      if (stored !== null && !touched) {
        set({
          hydrated: true,
          // 没有显式覆盖时用保存的模板快照，保证没有当前文档也能打开记录
          templateOverride: stored.templateOverride ?? stored.templateSnapshot,
          templateSnapshot: stored.templateSnapshot ?? stored.templateOverride,
          reads: stored.reads,
          selectedId: stored.selectedId,
        });
      } else {
        set({ hydrated: true });
      }
    } finally {
      hydrating = false;
    }
  },

  setTemplateOverride: (template) => {
    touched = true;
    set({ templateOverride: template });
  },

  rememberTemplate: (template) => {
    touched = true;
    set({ templateSnapshot: template });
  },

  setReads: (next) => {
    touched = true;
    set((state) => ({
      reads: typeof next === 'function' ? next(state.reads) : next,
    }));
  },

  setSelectedId: (id) => {
    touched = true;
    set((state) => ({
      selectedId: typeof id === 'function' ? id(state.selectedId) : id,
    }));
  },

  removeRead: (id) => {
    touched = true;
    set((state) => {
      const reads = state.reads.filter((item) => item.id !== id);
      return {
        reads,
        selectedId: state.selectedId === id ? (reads[0]?.id ?? null) : state.selectedId,
      };
    });
  },
}));

/** 自动保存（防抖 350ms；写入失败静默） */
let saveTimer: number | null = null;

function scheduleSave(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
  }
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    const state = useAlignStore.getState();
    if (!state.hydrated) {
      return;
    }
    void saveAlignSession({
      version: 1,
      templateOverride: state.templateOverride,
      templateSnapshot: state.templateSnapshot,
      reads: state.reads,
      selectedId: state.selectedId,
    } satisfies StoredAlignSession);
  }, 350);
}

useAlignStore.subscribe(scheduleSave);

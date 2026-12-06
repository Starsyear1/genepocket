/**
 * 测序比对页会话（模板 + 读段 + 比对结果）与历史记录。
 *
 * 规则：
 * 1. 会话按「当前打开的序列文件」隔离；切换到其他文件时自动换成该文件自己的
 *    会话（没有则从空白开始），不会把上一条序列的读段带过去；
 * 2. 切换到其他 Tab / 二级页时，比对页不会因为组件卸载而丢状态（含 AB1 峰图）；
 * 3. 每条完成的比对结果自动保存为一条历史记录，可单独调出查看、单独删除；
 * 4. 历史记录同样按文件隔离，删除文件时一并清理。
 *
 * 存储：IndexedDB `align:session:<docId>`（会话）与 `align:history:<docId>`（历史）。
 */
import { create } from 'zustand';

import type { Ab1Trace } from '../core/ab1';
import type { AlignResult, Topology } from '../types';
import {
  clearLegacyAlignSession,
  loadAlignHistory,
  loadAlignSession,
  loadLegacyAlignSession,
  saveAlignHistory,
  saveAlignSession,
} from './persist';

/** 没有打开文件时使用的存储 key */
const NO_DOC_KEY = '__none__';

/** 每个文件最多保留的历史记录数（读段带 AB1 峰图，限制体积） */
const MAX_ALIGN_HISTORY = 30;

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

/** 一条测序比对历史记录（readId 用于同一条读段重复比对时覆盖旧结果） */
export interface AlignHistoryEntry {
  id: string;
  docId: string;
  readId: string;
  createdAt: number;
  templateName: string;
  templateSequence: string;
  templateTopology: Topology;
  fileName: string;
  sequence: string;
  trace: Ab1Trace | null;
  result: AlignResult;
}

interface StoredAlignSession {
  version: 2;
  templateOverride: AlignTemplateSource | null;
  /** 最近一次比对实际使用的模板快照（重启后即使没有当前文档也能看记录） */
  templateSnapshot: AlignTemplateSource | null;
  reads: AlignReadItem[];
  selectedId: string | null;
}

export interface AlignState {
  /** 当前会话对应的文件（null = 没有打开文件） */
  docId: string | null;
  /** 是否已完成 IndexedDB 会话恢复 */
  hydrated: boolean;
  templateOverride: AlignTemplateSource | null;
  templateSnapshot: AlignTemplateSource | null;
  reads: AlignReadItem[];
  selectedId: string | null;
  history: AlignHistoryEntry[];
  /** 切换到某个文件的会话（相同时直接返回） */
  switchDoc: (docId: string | null, docName: string | null) => Promise<void>;
  setTemplateOverride: (template: AlignTemplateSource | null) => void;
  /** 记录本次比对真正使用的模板（自动保存用） */
  rememberTemplate: (template: AlignTemplateSource) => void;
  setReads: (next: AlignReadItem[] | ((current: AlignReadItem[]) => AlignReadItem[])) => void;
  setSelectedId: (id: string | null | ((current: string | null) => string | null)) => void;
  removeRead: (id: string) => void;
  /** 新增 / 覆盖一条历史记录（按 readId 去重） */
  addHistory: (entry: Omit<AlignHistoryEntry, 'id' | 'docId' | 'createdAt'>) => void;
  removeHistory: (id: string) => void;
  /** 文件被删除后清掉内存缓存，避免再次切换时把已删除的会话写回存储 */
  resetForDeletedDoc: (docId: string) => void;
}

function docKeyOf(docId: string | null): string {
  return docId ?? NO_DOC_KEY;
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

function isHistoryEntry(value: unknown): value is AlignHistoryEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.readId === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.templateName === 'string' &&
    typeof value.templateSequence === 'string' &&
    (value.templateTopology === 'circular' || value.templateTopology === 'linear') &&
    typeof value.fileName === 'string' &&
    typeof value.sequence === 'string' &&
    (value.trace === null || isRecord(value.trace)) &&
    isRecord(value.result)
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
    version: 2,
    templateOverride,
    templateSnapshot,
    reads: raw.reads.filter(isRead),
    selectedId: typeof raw.selectedId === 'string' ? raw.selectedId : null,
  };
}

function parseHistory(raw: unknown[]): AlignHistoryEntry[] {
  return raw.filter(isHistoryEntry).sort((a, b) => b.createdAt - a.createdAt);
}

function snapshotOf(state: AlignState): StoredAlignSession {
  return {
    version: 2,
    templateOverride: state.templateOverride,
    templateSnapshot: state.templateSnapshot,
    reads: state.reads,
    selectedId: state.selectedId,
  };
}

/** 用户是否已经开始操作（避免异步恢复覆盖刚导入的读段） */
let touched = false;
/** 文件切换令牌：避免快速切换时旧文件的异步读取覆盖新文件 */
let switchToken = 0;

export const useAlignStore = create<AlignState>((set, get) => ({
  docId: null,
  hydrated: false,
  templateOverride: null,
  templateSnapshot: null,
  reads: [],
  selectedId: null,
  history: [],

  switchDoc: async (docId, docName) => {
    const state = get();
    if (state.hydrated && state.docId === docId) {
      return;
    }
    // 先立即落盘上一个文件的会话，再切换到新文件
    flushAlignSave();

    switchToken += 1;
    const token = switchToken;
    touched = false;
    set({
      docId,
      hydrated: false,
      templateOverride: null,
      templateSnapshot: null,
      reads: [],
      selectedId: null,
      history: [],
    });

    const key = docKeyOf(docId);
    let stored = parseStored(await loadAlignSession<unknown>(key));

    // v2.3.0 的全局会话没有文件归属：仅当模板名与当前文件一致时迁移过来
    if (stored === null && docId !== null && docName !== null) {
      const legacy = parseStored(await loadLegacyAlignSession<unknown>());
      const legacyName = legacy?.templateSnapshot?.name ?? legacy?.templateOverride?.name ?? null;
      if (legacy !== null && legacyName === docName) {
        stored = legacy;
        await saveAlignSession(key, {
          version: 2,
          templateOverride: legacy.templateOverride,
          templateSnapshot: legacy.templateSnapshot,
          reads: legacy.reads,
          selectedId: legacy.selectedId,
        } satisfies StoredAlignSession);
        await clearLegacyAlignSession();
      }
    }

    const history = parseHistory(await loadAlignHistory<unknown>(key));
    if (token !== switchToken) {
      return;
    }
    if (touched) {
      // 恢复期间用户已开始导入：保留用户数据，只补上历史列表
      set({ hydrated: true, history });
      return;
    }
    set({
      hydrated: true,
      // 没有显式覆盖时用保存的模板快照，保证没有当前文档也能打开记录
      templateOverride: stored?.templateOverride ?? stored?.templateSnapshot ?? null,
      templateSnapshot: stored?.templateSnapshot ?? stored?.templateOverride ?? null,
      reads: stored?.reads ?? [],
      selectedId: stored?.selectedId ?? null,
      history,
    });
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

  addHistory: (entry) => {
    const state = get();
    if (!state.hydrated) {
      return;
    }
    const key = docKeyOf(state.docId);
    const existing = state.history.find((item) => item.readId === entry.readId);
    let history: AlignHistoryEntry[];
    if (existing !== undefined) {
      history = state.history.map((item) =>
        item.readId === entry.readId
          ? {
              ...item,
              ...entry,
              id: item.id,
              docId: key,
              createdAt: item.createdAt,
            }
          : item,
      );
    } else {
      history = [
        {
          ...entry,
          id: `ah-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          docId: key,
          createdAt: Date.now(),
        },
        ...state.history,
      ].slice(0, MAX_ALIGN_HISTORY);
    }
    set({ history });
    void saveAlignHistory(key, history);
  },

  removeHistory: (id) => {
    const state = get();
    const history = state.history.filter((item) => item.id !== id);
    set({ history });
    void saveAlignHistory(docKeyOf(state.docId), history);
  },

  resetForDeletedDoc: (docId) => {
    if (get().docId !== docId) {
      return;
    }
    switchToken += 1;
    if (typeof window !== 'undefined' && saveTimer !== null) {
      window.clearTimeout(saveTimer);
    }
    saveTimer = null;
    touched = false;
    set({
      docId: null,
      hydrated: false,
      templateOverride: null,
      templateSnapshot: null,
      reads: [],
      selectedId: null,
      history: [],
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
    void saveAlignSession(docKeyOf(state.docId), snapshotOf(state));
  }, 350);
}

/** 立即写入当前文件的会话（切换文件 / 删除文件前调用） */
export function flushAlignSave(): void {
  if (typeof window !== 'undefined' && saveTimer !== null) {
    window.clearTimeout(saveTimer);
  }
  saveTimer = null;
  const state = useAlignStore.getState();
  if (!state.hydrated) {
    return;
  }
  void saveAlignSession(docKeyOf(state.docId), snapshotOf(state));
}

useAlignStore.subscribe(scheduleSave);

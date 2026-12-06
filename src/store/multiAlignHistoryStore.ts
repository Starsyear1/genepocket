/**
 * 多序列比对历史记录（IndexedDB `multi:history`）。
 *
 * 与测序比对不同：这里的历史记录**不绑定当前打开的文件**，换文件后仍然保留，
 * 可随时调出查看或单独删除。一条记录 = 一条导入序列与模板的比对结果。
 */
import { create } from 'zustand';

import type { AlignAlphabet } from '../core/align';
import type { AlignResult, Topology } from '../types';
import { loadMultiHistory, saveMultiHistory } from './persist';

/** 最多保留的记录数（每条都含模板与查询序列，避免无限增长） */
const MAX_ENTRIES = 60;

export interface MultiAlignHistoryEntry {
  id: string;
  /** 来源序列 id：同一条序列重复比对时覆盖旧结果 */
  sourceId: string;
  createdAt: number;
  templateName: string;
  templateSequence: string;
  templateTopology: Topology;
  alphabet: AlignAlphabet;
  name: string;
  sequence: string;
  result: AlignResult;
}

interface MultiAlignHistoryState {
  hydrated: boolean;
  entries: MultiAlignHistoryEntry[];
  hydrate: () => Promise<void>;
  add: (entry: Omit<MultiAlignHistoryEntry, 'id' | 'createdAt'>) => void;
  remove: (id: string) => void;
  clear: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function isEntry(value: unknown): value is MultiAlignHistoryEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.sourceId === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.templateName === 'string' &&
    typeof value.templateSequence === 'string' &&
    (value.templateTopology === 'circular' || value.templateTopology === 'linear') &&
    (value.alphabet === 'dna' || value.alphabet === 'protein') &&
    typeof value.name === 'string' &&
    typeof value.sequence === 'string' &&
    isRecord(value.result)
  );
}

let hydrating = false;

export const useMultiAlignHistoryStore = create<MultiAlignHistoryState>((set, get) => ({
  hydrated: false,
  entries: [],

  hydrate: async () => {
    if (get().hydrated || hydrating) {
      return;
    }
    hydrating = true;
    try {
      const raw = await loadMultiHistory<unknown>();
      set({
        hydrated: true,
        entries: raw
          .filter(isEntry)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, MAX_ENTRIES),
      });
    } finally {
      hydrating = false;
    }
  },

  add: (entry) => {
    const state = get();
    const existing = state.entries.find((item) => item.sourceId === entry.sourceId);
    let entries: MultiAlignHistoryEntry[];
    if (existing !== undefined) {
      entries = state.entries.map((item) =>
        item.sourceId === entry.sourceId
          ? { ...item, ...entry, id: item.id, createdAt: item.createdAt }
          : item,
      );
    } else {
      entries = [
        {
          ...entry,
          id: `mh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: Date.now(),
        },
        ...state.entries,
      ].slice(0, MAX_ENTRIES);
    }
    set({ entries });
    void saveMultiHistory(entries);
  },

  remove: (id) => {
    const entries = get().entries.filter((item) => item.id !== id);
    set({ entries });
    void saveMultiHistory(entries);
  },

  clear: () => {
    set({ entries: [] });
    void saveMultiHistory([]);
  },
}));

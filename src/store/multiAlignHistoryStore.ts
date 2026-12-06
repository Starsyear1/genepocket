/**
 * 多序列比对历史记录（IndexedDB `multi:history`）。
 *
 * 与测序比对不同：这里的历史记录**不绑定当前打开的文件**，换文件后仍然保留，
 * 可随时调出查看或单独删除。一条记录 = 一次多序列比对（包含本次导入的所有序列）。
 */
import { create } from 'zustand';

import type { AlignAlphabet } from '../core/align';
import type { AlignResult, Topology } from '../types';
import { loadMultiHistory, saveMultiHistory } from './persist';

/** 最多保留的记录数（每条都含模板与全部查询序列，避免无限增长） */
const MAX_ENTRIES = 20;

/** 历史记录中的单条序列结果 */
export interface MultiAlignHistoryRecord {
  name: string;
  sequence: string;
  result: AlignResult | null;
  error?: string;
}

export interface MultiAlignHistoryEntry {
  id: string;
  createdAt: number;
  templateName: string;
  templateSequence: string;
  templateTopology: Topology;
  alphabet: AlignAlphabet;
  /** 本次比对导入的所有序列 */
  records: MultiAlignHistoryRecord[];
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

function isHistoryRecord(value: unknown): value is MultiAlignHistoryRecord {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.name === 'string' &&
    typeof value.sequence === 'string' &&
    (value.result === null || isRecord(value.result)) &&
    (value.error === undefined || typeof value.error === 'string')
  );
}

function isEntry(value: unknown): value is MultiAlignHistoryEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.templateName === 'string' &&
    typeof value.templateSequence === 'string' &&
    (value.templateTopology === 'circular' || value.templateTopology === 'linear') &&
    (value.alphabet === 'dna' || value.alphabet === 'protein') &&
    Array.isArray(value.records) &&
    value.records.length > 0 &&
    value.records.every(isHistoryRecord)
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
    if (entry.records.length === 0) {
      return;
    }
    const entries = [
      {
        ...entry,
        id: `mh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
      },
      ...get().entries,
    ].slice(0, MAX_ENTRIES);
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

/**
 * 引物设计历史记录（localStorage，键 `gp.primerHistory.v1`）。
 *
 * 一条记录 = 一组设计好的引物对 + 用户命名的正/反向名称 + 参数快照，
 * 用于复制（名称 + 序列，Tab 分隔，可直接粘贴 Excel）和回看。
 */
import { create } from 'zustand';

import type { AmpliconMode } from '../core/primers';
import type { CandidatePrimer, PrimerParams, PrimerWarning } from '../types';

const KEY = 'gp.primerHistory.v1';
/** 最多保留的记录数（避免 localStorage 无限膨胀） */
const MAX_ENTRIES = 200;

export interface PrimerHistoryEntry {
  id: string;
  createdAt: number;
  mode: AmpliconMode;
  forwardName: string;
  reverseName: string;
  forward: CandidatePrimer;
  reverse: CandidatePrimer;
  /** 目标序列内部坐标（0-based） */
  productStart: number;
  productEnd: number;
  productSize: number;
  score: number;
  tmDelta: number;
  warnings: PrimerWarning[];
  /** 目标序列长度 */
  targetLength: number;
  /** 设计时的参数快照 */
  params: PrimerParams;
}

interface PrimerHistoryState {
  entries: PrimerHistoryEntry[];
  add: (entry: Omit<PrimerHistoryEntry, 'id' | 'createdAt'>) => PrimerHistoryEntry;
  remove: (id: string) => void;
  /** 批量删除（一次写盘） */
  removeMany: (ids: string[]) => void;
  clear: () => void;
}

function load(): PrimerHistoryEntry[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is PrimerHistoryEntry => {
      const entry = item as Partial<PrimerHistoryEntry> | null;
      return (
        entry !== null &&
        typeof entry === 'object' &&
        typeof entry.id === 'string' &&
        typeof entry.forwardName === 'string' &&
        typeof entry.reverseName === 'string' &&
        entry.forward !== undefined &&
        entry.reverse !== undefined
      );
    });
  } catch {
    return [];
  }
}

function save(entries: PrimerHistoryEntry[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // 配额满 / 隐私模式：保存失败不影响当前设计结果
  }
}

export const usePrimerHistoryStore = create<PrimerHistoryState>((set, get) => ({
  entries: load(),

  add: (entry) => {
    const full: PrimerHistoryEntry = {
      ...entry,
      id: `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    const entries = [full, ...get().entries].slice(0, MAX_ENTRIES);
    save(entries);
    set({ entries });
    return full;
  },

  remove: (id) => {
    const entries = get().entries.filter((item) => item.id !== id);
    save(entries);
    set({ entries });
  },

  removeMany: (ids) => {
    if (ids.length === 0) {
      return;
    }
    const drop = new Set(ids);
    const entries = get().entries.filter((item) => !drop.has(item.id));
    save(entries);
    set({ entries });
  },

  clear: () => {
    save([]);
    set({ entries: [] });
  },
}));

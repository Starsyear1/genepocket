/**
 * 自动注释标签库设置。
 *
 * - 内置标签：来自 `data/featureLibrary`，可启用 / 停用，不能修改序列；
 * - 自定义标签：用户自己填写名称、类型、分类与检索序列；
 * - 持久化：localStorage 同步键 `gp.featureLibrary.v1`（轻量偏好）。
 */
import { create } from 'zustand';

import {
  BUILTIN_FEATURE_LIBRARY,
  FEATURE_LIB_CATEGORIES,
  type FeatureLibCategory,
  type FeatureLibraryEntry,
} from '../data/featureLibrary';
import { FEATURE_TYPES } from '../io/colorMap';
import type { FeatureType } from '../types';

const KEY = 'gp.featureLibrary.v1';

export interface CustomFeatureEntry {
  id: string;
  name: string;
  type: FeatureType;
  category: FeatureLibCategory;
  sequence: string;
  extendToOrf?: boolean;
}

/** 内置标签的本地覆盖（不修改内置数据本身） */
export type BuiltinOverride = Partial<Omit<CustomFeatureEntry, 'id'>>;

interface Persisted {
  custom: CustomFeatureEntry[];
  disabledBuiltinIds: string[];
  builtinOverrides: Record<string, BuiltinOverride>;
}

export interface FeatureLibraryState {
  custom: CustomFeatureEntry[];
  disabledBuiltinIds: string[];
  builtinOverrides: Record<string, BuiltinOverride>;
  addCustom: (entry: Omit<CustomFeatureEntry, 'id'>) => string | null;
  updateCustom: (id: string, patch: Partial<Omit<CustomFeatureEntry, 'id'>>) => void;
  removeCustom: (id: string) => void;
  setBuiltinEnabled: (id: string, enabled: boolean) => void;
  /** 修改内置标签的名称 / 类型 / 分类 / 序列（写入本地覆盖） */
  updateBuiltin: (id: string, patch: BuiltinOverride) => boolean;
  /** 恢复单条内置标签 */
  resetBuiltin: (id: string) => void;
  /** 重新启用并恢复全部内置标签（保留自定义标签） */
  restoreBuiltins: () => void;
}

/** 检索序列规范化：只保留 IUPAC 碱基字母，U 转 T */
export function normalizeFeatureSequence(input: string): string | null {
  const text = input.toUpperCase().replace(/[^ACGTURYSWKMBDHVN]/g, '').replace(/U/g, 'T');
  if (text.length < 6 || text.length > 20000) {
    return null;
  }
  return text;
}

function isCategory(value: unknown): value is FeatureLibCategory {
  return FEATURE_LIB_CATEGORIES.some((item) => item.id === value);
}

function isFeatureType(value: unknown): value is FeatureType {
  return FEATURE_TYPES.includes(value as FeatureType);
}

function sanitizeCustom(value: unknown): CustomFeatureEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: CustomFeatureEntry[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const raw = item as Partial<CustomFeatureEntry>;
    if (typeof raw.id !== 'string' || typeof raw.name !== 'string') {
      continue;
    }
    const sequence = normalizeFeatureSequence(typeof raw.sequence === 'string' ? raw.sequence : '');
    if (raw.name.trim() === '' || sequence === null || !isCategory(raw.category) || !isFeatureType(raw.type)) {
      continue;
    }
    out.push({
      id: raw.id,
      name: raw.name.trim().slice(0, 80),
      type: raw.type,
      category: raw.category,
      sequence,
      extendToOrf: raw.extendToOrf === true,
    });
  }
  return out;
}

function sanitizeDisabled(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const builtinIds = new Set(BUILTIN_FEATURE_LIBRARY.map((entry) => entry.id));
  return Array.from(new Set(value.filter((id): id is string => typeof id === 'string' && builtinIds.has(id))));
}

function sanitizeOverrides(value: unknown): Record<string, BuiltinOverride> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const ids = new Set(BUILTIN_FEATURE_LIBRARY.map((entry) => entry.id));
  const out: Record<string, BuiltinOverride> = {};
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!ids.has(id) || raw === null || typeof raw !== 'object') {
      continue;
    }
    const item = raw as Record<string, unknown>;
    const patch: BuiltinOverride = {};
    if (typeof item.name === 'string' && item.name.trim() !== '') {
      patch.name = item.name.trim().slice(0, 80);
    }
    if (isCategory(item.category)) {
      patch.category = item.category;
    }
    if (isFeatureType(item.type)) {
      patch.type = item.type;
    }
    if (typeof item.sequence === 'string') {
      const sequence = normalizeFeatureSequence(item.sequence);
      if (sequence !== null) {
        patch.sequence = sequence;
      }
    }
    if (typeof item.extendToOrf === 'boolean') {
      patch.extendToOrf = item.extendToOrf;
    }
    if (Object.keys(patch).length > 0) {
      out[id] = patch;
    }
  }
  return out;
}

function load(): Persisted {
  if (typeof window === 'undefined') {
    return { custom: [], disabledBuiltinIds: [], builtinOverrides: {} };
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return { custom: [], disabledBuiltinIds: [], builtinOverrides: {} };
    }
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    return {
      custom: sanitizeCustom(parsed.custom),
      disabledBuiltinIds: sanitizeDisabled(parsed.disabledBuiltinIds),
      builtinOverrides: sanitizeOverrides(parsed.builtinOverrides),
    };
  } catch {
    return { custom: [], disabledBuiltinIds: [], builtinOverrides: {} };
  }
}

function save(state: Persisted): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 配额满 / 隐私模式：偏好保存失败不影响功能
  }
}

/** 内置（启用中，应用本地覆盖）+ 自定义，供自动注释扫描 */
export function activeFeatureEntries(state: Persisted): FeatureLibraryEntry[] {
  const disabled = new Set(state.disabledBuiltinIds);
  return [
    ...BUILTIN_FEATURE_LIBRARY.filter((entry) => !disabled.has(entry.id)).map((entry) => {
      const patch = state.builtinOverrides[entry.id];
      return patch === undefined ? entry : { ...entry, ...patch };
    }),
    ...state.custom.map((entry) => ({ ...entry, builtin: false })),
  ];
}

export const useFeatureLibraryStore = create<FeatureLibraryState>((set, get) => ({
  ...load(),

  addCustom: (entry) => {
    const name = entry.name.trim();
    const sequence = normalizeFeatureSequence(entry.sequence);
    if (name === '' || sequence === null) {
      return null;
    }
    const id = `fl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    set({
      custom: [
        ...get().custom,
        {
          id,
          name: name.slice(0, 80),
          type: entry.type,
          category: entry.category,
          sequence,
          extendToOrf: entry.extendToOrf === true,
        },
      ],
    });
    return id;
  },

  updateCustom: (id, patch) => {
    set((state) => ({
      custom: state.custom.map((entry) => {
        if (entry.id !== id) {
          return entry;
        }
        const name = patch.name === undefined ? entry.name : patch.name.trim().slice(0, 80);
        const sequence =
          patch.sequence === undefined ? entry.sequence : normalizeFeatureSequence(patch.sequence) ?? entry.sequence;
        return {
          ...entry,
          name: name === '' ? entry.name : name,
          sequence,
          type: patch.type ?? entry.type,
          category: patch.category ?? entry.category,
          extendToOrf: patch.extendToOrf ?? entry.extendToOrf,
        };
      }),
    }));
  },

  removeCustom: (id) => {
    set((state) => ({ custom: state.custom.filter((entry) => entry.id !== id) }));
  },

  setBuiltinEnabled: (id, enabled) => {
    if (!BUILTIN_FEATURE_LIBRARY.some((entry) => entry.id === id)) {
      return;
    }
    set((state) => {
      const next = new Set(state.disabledBuiltinIds);
      if (enabled) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { disabledBuiltinIds: [...next] };
    });
  },

  updateBuiltin: (id, patch) => {
    if (!BUILTIN_FEATURE_LIBRARY.some((entry) => entry.id === id)) {
      return false;
    }
    let valid = true;
    set((state) => {
      const current: BuiltinOverride = { ...state.builtinOverrides[id] };
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (name === '') {
          valid = false;
        } else {
          current.name = name.slice(0, 80);
        }
      }
      if (patch.sequence !== undefined) {
        const sequence = normalizeFeatureSequence(patch.sequence);
        if (sequence === null) {
          valid = false;
        } else {
          current.sequence = sequence;
        }
      }
      if (patch.type !== undefined) {
        current.type = patch.type;
      }
      if (patch.category !== undefined) {
        current.category = patch.category;
      }
      if (patch.extendToOrf !== undefined) {
        current.extendToOrf = patch.extendToOrf;
      }
      return { builtinOverrides: { ...state.builtinOverrides, [id]: current } };
    });
    return valid;
  },

  resetBuiltin: (id) => {
    set((state) => {
      if (state.builtinOverrides[id] === undefined) {
        return {};
      }
      const next = { ...state.builtinOverrides };
      delete next[id];
      return { builtinOverrides: next };
    });
  },

  restoreBuiltins: () => {
    set({ disabledBuiltinIds: [], builtinOverrides: {} });
  },
}));

useFeatureLibraryStore.subscribe((state) => {
  save({
    custom: state.custom,
    disabledBuiltinIds: state.disabledBuiltinIds,
    builtinOverrides: state.builtinOverrides,
  });
});

export default useFeatureLibraryStore;

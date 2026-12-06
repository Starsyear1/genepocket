/**
 * 常用酶（五角星）偏好。
 *
 * - 内置常用酶 = enzymes.json 的 c === 1；首次使用默认全部点亮。
 * - 用户可在「设置 → 酶库数据管理」里增删常用酶，「恢复默认」回到内置集合。
 * - 持久化：localStorage 同步键 `gp.commonEnzymes.v1`（轻量偏好，不走 IndexedDB）。
 */
import { create } from 'zustand';

import { COMMON_ENZYMES } from '../data/enzymes';

export interface EnzymeCommonState {
  /** 自定义后的完整常用酶名列表；null = 使用内置默认 */
  custom: string[] | null;
  /** 切换某个酶的常用状态 */
  toggle: (name: string) => void;
  /** 整体替换常用酶名单（CSV 导入）；空数组 = 一个都不选 */
  setNames: (names: readonly string[]) => void;
  /** 恢复内置默认 */
  reset: () => void;
}

const KEY = 'gp.commonEnzymes.v1';

/** 内置常用酶名（大写） */
export const BUILTIN_COMMON_NAMES: readonly string[] = Object.freeze(
  COMMON_ENZYMES.map((enzyme) => enzyme.name.toUpperCase()),
);

const BUILTIN_SET = new Set(BUILTIN_COMMON_NAMES);

function normalizeNames(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().toUpperCase()),
    ),
  );
}

function isBuiltinDefault(names: readonly string[]): boolean {
  return names.length === BUILTIN_COMMON_NAMES.length && names.every((name) => BUILTIN_SET.has(name));
}

function load(): string[] | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as { favorites?: unknown };
    if (!Array.isArray(parsed.favorites)) {
      return null;
    }
    const names = normalizeNames(parsed.favorites);
    // 存的就是内置默认 → 仍然视为默认，后续内置列表升级可自动跟随
    return isBuiltinDefault(names) ? null : names;
  } catch {
    return null;
  }
}

/** 当前生效的常用酶名（大写） */
export function commonEnzymeNames(custom: readonly string[] | null): readonly string[] {
  return custom ?? BUILTIN_COMMON_NAMES;
}

/** 是否为常用酶 */
export function isCommonEnzyme(name: string, custom: readonly string[] | null): boolean {
  const key = name.trim().toUpperCase();
  return custom === null ? BUILTIN_SET.has(key) : custom.includes(key);
}

export const useEnzymeCommonStore = create<EnzymeCommonState>((set, get) => ({
  custom: load(),
  toggle: (raw) => {
    const name = raw.trim().toUpperCase();
    if (name === '') {
      return;
    }
    const current = commonEnzymeNames(get().custom);
    const next = current.includes(name)
      ? current.filter((item) => item !== name)
      : [...current, name];
    set({ custom: isBuiltinDefault(next) ? null : next });
  },
  setNames: (raw) => {
    const names = normalizeNames(raw);
    set({ custom: isBuiltinDefault(names) ? null : names });
  },
  reset: () => set({ custom: null }),
}));

useEnzymeCommonStore.subscribe((state) => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (state.custom === null) {
      window.localStorage.removeItem(KEY);
    } else {
      window.localStorage.setItem(KEY, JSON.stringify({ favorites: state.custom }));
    }
  } catch {
    // 配额满 / 隐私模式：偏好保存失败不影响功能
  }
});

export default useEnzymeCommonStore;

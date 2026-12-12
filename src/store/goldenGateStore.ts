/**
 * Golden Gate 酶标记偏好。
 *
 * - 内置 Golden Gate 酶 = 9 个常用 IIS 型酶（大写），首次使用默认全部命中。
 * - 用户可在「设置 → 酶库数据管理」的酶详情里给 IIS 型酶打 / 取消标记，
 *   「恢复默认」回到内置集合。
 * - 持久化：localStorage 同步键 `gp.goldenGateEnzymes.v1`（轻量偏好，不走 IndexedDB）。
 */
import { create } from 'zustand';

export interface EnzymeGoldenGateState {
  /** 自定义后的完整 Golden Gate 酶名列表；null = 使用内置默认 */
  custom: string[] | null;
  /** 切换某个酶的 Golden Gate 标记 */
  toggle: (name: string) => void;
  /** 整体替换名单；空数组 = 一个都不命中 */
  setNames: (names: readonly string[]) => void;
  /** 恢复内置默认 */
  reset: () => void;
}

const KEY = 'gp.goldenGateEnzymes.v1';

/** 内置 Golden Gate 酶名（大写） */
export const BUILTIN_GOLDEN_GATE_NAMES: readonly string[] = Object.freeze([
  'BBSI',
  'BFUAI',
  'BSAI',
  'BSMBI',
  'BSPQI',
  'BTGZI',
  'ESP3I',
  'PAQCI',
  'SAPI',
]);

const BUILTIN_SET = new Set(BUILTIN_GOLDEN_GATE_NAMES);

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
  return (
    names.length === BUILTIN_GOLDEN_GATE_NAMES.length &&
    names.every((name) => BUILTIN_SET.has(name))
  );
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
    const parsed = JSON.parse(raw) as { goldenGate?: unknown };
    if (!Array.isArray(parsed.goldenGate)) {
      return null;
    }
    const names = normalizeNames(parsed.goldenGate);
    // 存的就是内置默认 → 仍然视为默认，后续内置列表升级可自动跟随
    return isBuiltinDefault(names) ? null : names;
  } catch {
    return null;
  }
}

/** 当前生效的 Golden Gate 酶名（大写） */
export function goldenGateEnzymeNames(custom: readonly string[] | null): readonly string[] {
  return custom ?? BUILTIN_GOLDEN_GATE_NAMES;
}

/** 是否为 Golden Gate 酶 */
export function isGoldenGateEnzyme(name: string, custom: readonly string[] | null): boolean {
  const key = name.trim().toUpperCase();
  return custom === null ? BUILTIN_SET.has(key) : custom.includes(key);
}

export const useEnzymeGoldenGateStore = create<EnzymeGoldenGateState>((set, get) => ({
  custom: load(),
  toggle: (raw) => {
    const name = raw.trim().toUpperCase();
    if (name === '') {
      return;
    }
    const current = goldenGateEnzymeNames(get().custom);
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

useEnzymeGoldenGateStore.subscribe((state) => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (state.custom === null) {
      window.localStorage.removeItem(KEY);
    } else {
      window.localStorage.setItem(KEY, JSON.stringify({ goldenGate: state.custom }));
    }
  } catch {
    // 配额满 / 隐私模式：偏好保存失败不影响功能
  }
});

export default useEnzymeGoldenGateStore;

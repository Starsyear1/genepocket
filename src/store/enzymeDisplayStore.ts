/**
 * 酶切显示设置 store。
 *
 * 数据流：
 *   酶切显示设置浮层（'enzymeSettings'）与图谱底部控制面板写入本 store；
 *   图谱页（MapPage）与序列页（SequencePage 的 enzymeMarks）读取本 store 过滤。
 *
 * 过滤语义（V2，多选）：
 *   - libs      当前酶池（多选）：任意一个命中所属供应商即可显示；空数组 = 一个都不选。
 *   - filters   筛选方案（多选）：任意一个方案通过即可显示；空数组 = 一个都不选。
 *   - manualMode / manualSelected
 *               手动显示：开启后完全由勾选的酶决定显示，不再看酶池与筛选方案。
 *   - custom    手动添加的酶名：自动模式下始终显示（无视 libs/filters）。
 *   - showOnMap / showOnSeq  图谱区 / 序列区是否显示酶切位点
 *
 * 持久化：localStorage 同步键 `gp.enzymeDisplay.v1`（轻量偏好，不走 IndexedDB）。
 * 兼容旧版单值 lib/filter 与 visibleOverride。
 */
import { create } from 'zustand';

export type EnzymeLib = 'nebThermo' | 'neb' | 'thermo' | 'takara' | 'yugong' | 'common' | 'all';

export type EnzymeFilter =
  | 'single'
  | 'double'
  | 'both'
  | 'iis'
  | 'blunt'
  | 'sticky'
  | 'commercial'
  | 'neb'
  | 'thermo'
  | 'yugong'
  | 'all'
  | 'price20';

export interface EnzymeDisplayState {
  /** 当前酶池（多选，空 = 全不选） */
  libs: EnzymeLib[];
  /** 筛选方案（多选，空 = 全不选） */
  filters: EnzymeFilter[];
  /** 单次反应价格上限（元），「价格」筛选方案使用 */
  priceMax: number;
  /** 手动显示：开启后由 manualSelected 决定显示 */
  manualMode: boolean;
  /** 手动勾选的酶名（大写规范存储） */
  manualSelected: string[];
  /** 手动添加到列表的酶名（大写规范存储）——自动模式下始终显示 */
  custom: string[];
  /** 已归档（隐藏）的酶名（大写规范存储）：从酶库列表与所有选酶入口隐藏 */
  archived: string[];
  showOnMap: boolean;
  showOnSeq: boolean;
  setLibs: (libs: EnzymeLib[]) => void;
  toggleLib: (lib: EnzymeLib) => void;
  setFilters: (filters: EnzymeFilter[]) => void;
  toggleFilter: (filter: EnzymeFilter) => void;
  setPriceMax: (value: number) => void;
  setManualMode: (value: boolean) => void;
  setManualSelected: (name: string, visible: boolean) => void;
  setManualSelection: (names: string[]) => void;
  addCustom: (name: string) => void;
  removeCustom: (name: string) => void;
  archiveEnzyme: (name: string) => void;
  unarchiveEnzyme: (name: string) => void;
  setShowOnMap: (show: boolean) => void;
  setShowOnSeq: (show: boolean) => void;
  reset: () => void;
}

const KEY = 'gp.enzymeDisplay.v1';

const ALL_LIBS: readonly EnzymeLib[] = ['neb', 'thermo', 'takara', 'yugong', 'common', 'all'];

const ALL_FILTERS: readonly EnzymeFilter[] = [
  'single',
  'double',
  'iis',
  'blunt',
  'sticky',
  'all',
  'price20',
];

/**
 * 「全部 / 所有酶」与其他选项互斥：包含 all 时只保留 all。
 * 酶池与筛选方案共用；旧版本持久化的供应商类方案（commercial/neb/thermo/yugong）
 * 已不在 ALL_FILTERS 中，load 时会被丢弃。
 */
function exclusiveAll<T extends string>(list: readonly T[], all: T): T[] {
  return list.includes(all) ? [all] : Array.from(new Set(list));
}

/**
 * 酶池的「常用酶」与「全部」都是整池模式：勾选后只保留自己，
 * 与供应商多选互斥（其余选项在 UI 中灰度）。
 */
function exclusivePool(list: readonly EnzymeLib[]): EnzymeLib[] {
  if (list.includes('all')) {
    return ['all'];
  }
  if (list.includes('common')) {
    return ['common'];
  }
  return Array.from(new Set(list));
}

const DEFAULTS = {
  // 「NEB & Thermo」合并项已取消，默认同时勾选两家；「双+单」拆成两个方案
  libs: ['neb', 'thermo'] as EnzymeLib[],
  filters: ['single', 'double'] as EnzymeFilter[],
  priceMax: 20,
  manualMode: false,
  manualSelected: [] as string[],
  custom: [] as string[],
  archived: [] as string[],
  showOnMap: true,
  showOnSeq: true,
};

type Persisted = Pick<
  EnzymeDisplayState,
  | 'libs'
  | 'filters'
  | 'priceMax'
  | 'manualMode'
  | 'manualSelected'
  | 'custom'
  | 'archived'
  | 'showOnMap'
  | 'showOnSeq'
>;

function asLibs(value: unknown): EnzymeLib[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const out = value.filter((item): item is EnzymeLib =>
    typeof item === 'string' && (ALL_LIBS as readonly string[]).includes(item),
  );
  // 旧版可能只存了已下线的 'nebThermo'，回落到新默认值
  if (value.length > 0 && out.length === 0) {
    return null;
  }
  return Array.from(new Set(out));
}

function asFilters(value: unknown): EnzymeFilter[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  // 旧版「Golden Gate 酶」与「IIS 酶」判定完全相同，已合并为 iis
  const out = value
    .map((item) => (item === 'goldenGate' ? 'iis' : item))
    .filter((item): item is EnzymeFilter =>
      typeof item === 'string' && (ALL_FILTERS as readonly string[]).includes(item),
    );
  // 旧版可能只存了已下线的 'both'，回落到「单 + 双」
  if (value.length > 0 && out.length === 0) {
    return null;
  }
  return Array.from(new Set(out));
}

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

function load(): Persisted {
  if (typeof window === 'undefined') {
    return DEFAULTS;
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return DEFAULTS;
    }
    const parsed = JSON.parse(raw) as Partial<Persisted> & {
      lib?: EnzymeLib;
      filter?: EnzymeFilter;
      visibleOverride?: Record<string, boolean>;
    };
    const libs =
      asLibs(parsed.libs) ??
      (typeof parsed.lib === 'string' && (ALL_LIBS as readonly string[]).includes(parsed.lib)
        ? [parsed.lib]
        : DEFAULTS.libs);
    const filters =
      asFilters(parsed.filters) ??
      (typeof parsed.filter === 'string' &&
      (ALL_FILTERS as readonly string[]).includes(parsed.filter)
        ? [parsed.filter]
        : DEFAULTS.filters);
    const legacyOverrides =
      parsed.visibleOverride !== null &&
      typeof parsed.visibleOverride === 'object' &&
      parsed.visibleOverride !== undefined
        ? Object.entries(parsed.visibleOverride)
            .filter(([, visible]) => visible === true)
            .map(([name]) => name.toUpperCase())
        : [];
    const custom = normalizeNames(parsed.custom);
    const manualSelected = normalizeNames([
      ...(Array.isArray(parsed.manualSelected) ? parsed.manualSelected : []),
      ...legacyOverrides,
      ...custom,
    ]);
    const priceMax =
      typeof parsed.priceMax === 'number' && Number.isFinite(parsed.priceMax) && parsed.priceMax > 0
        ? parsed.priceMax
        : DEFAULTS.priceMax;
    return {
      libs: exclusivePool(libs),
      filters: exclusiveAll(filters, 'all'),
      priceMax,
      manualMode:
        typeof parsed.manualMode === 'boolean' ? parsed.manualMode : legacyOverrides.length > 0,
      manualSelected,
      custom,
      archived: normalizeNames(parsed.archived),
      showOnMap: parsed.showOnMap ?? true,
      showOnSeq: parsed.showOnSeq ?? true,
    };
  } catch {
    return DEFAULTS;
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

export const useEnzymeDisplayStore = create<EnzymeDisplayState>((set) => ({
  ...load(),
  setLibs: (libs) => set({ libs: exclusivePool(libs) }),
  toggleLib: (lib) =>
    set((state) => {
      if (lib === 'all' || lib === 'common') {
        return { libs: state.libs.includes(lib) ? [] : [lib] };
      }
      const base = state.libs.filter((item) => item !== 'all' && item !== 'common');
      return {
        libs: base.includes(lib)
          ? base.filter((item) => item !== lib)
          : [...base, lib],
      };
    }),
  setFilters: (filters) => set({ filters: exclusiveAll(filters, 'all') }),
  setPriceMax: (priceMax) =>
    set(() =>
      Number.isFinite(priceMax) && priceMax > 0 ? { priceMax } : {},
    ),
  toggleFilter: (filter) =>
    set((state) => {
      if (filter === 'all') {
        return { filters: state.filters.includes('all') ? [] : ['all'] };
      }
      const base = state.filters.filter((item) => item !== 'all');
      return {
        filters: base.includes(filter)
          ? base.filter((item) => item !== filter)
          : [...base, filter],
      };
    }),
  setManualMode: (manualMode) => set({ manualMode }),
  setManualSelected: (raw, visible) =>
    set((state) => {
      const name = raw.trim().toUpperCase();
      if (name === '') {
        return state;
      }
      const next = visible
        ? Array.from(new Set([...state.manualSelected, name]))
        : state.manualSelected.filter((item) => item !== name);
      return { manualSelected: next };
    }),
  setManualSelection: (names) => set({ manualSelected: normalizeNames(names) }),
  addCustom: (raw) =>
    set((state) => {
      const name = raw.trim().toUpperCase();
      if (name === '' || state.custom.includes(name)) {
        return state;
      }
      return { custom: [...state.custom, name] };
    }),
  removeCustom: (name) =>
    set((state) => ({ custom: state.custom.filter((n) => n !== name.toUpperCase()) })),
  archiveEnzyme: (raw) =>
    set((state) => {
      const name = raw.trim().toUpperCase();
      if (name === '' || state.archived.includes(name)) {
        return state;
      }
      return { archived: [...state.archived, name] };
    }),
  unarchiveEnzyme: (raw) => {
    const name = raw.trim().toUpperCase();
    set((state) => ({ archived: state.archived.filter((n) => n !== name) }));
  },
  setShowOnMap: (showOnMap) => set({ showOnMap }),
  setShowOnSeq: (showOnSeq) => set({ showOnSeq }),
  reset: () => set({ ...DEFAULTS }),
}));

// 订阅持久化（只存偏好字段）
useEnzymeDisplayStore.subscribe((state) => {
  save({
    libs: state.libs,
    filters: state.filters,
    priceMax: state.priceMax,
    manualMode: state.manualMode,
    manualSelected: state.manualSelected,
    custom: state.custom,
    archived: state.archived,
    showOnMap: state.showOnMap,
    showOnSeq: state.showOnSeq,
  });
});

export default useEnzymeDisplayStore;

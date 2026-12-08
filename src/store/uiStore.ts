/**
 * UI store（ARCHITECTURE §7.2）。
 *
 * 唯一可变 UI 状态源：Tab / 二级页 / 主题 / 语言 / 视图偏好 / 选区 / 搜索 / 高亮
 * / 弹层栈 / Toast / 确认框。设置（AppSettings）也挂在这里，保证「改完立即持久化」。
 *
 * 导航不用 router：`tab` + `subPage` 两层，Android 返回键映射到 `back()`。
 */
import { create } from 'zustand';

import {
  aaApproxFindAll,
  aaFindAll,
  dnaApproxFindAll,
  dnaFindAll,
  labelFindAll,
  normalizeDnaQuery,
  type ApproxSequenceHit,
  type LabelHit,
  type SearchDirection,
  type SearchMode,
} from '../core/search';
import { setLanguage as applyI18nLanguage } from '../i18n';
import type {
  AppSettings,
  Language,
  Range,
  Selection,
  SeqViewPrefs,
  ThemeMode,
  Topology,
} from '../types';
import { useDocStore } from './docStore';
import { useGpOverlayStore } from './gpOverlayStore';
import { createDefaultSettings, loadSettings, saveSettings } from './persist';

export type TabId = 'files' | 'seq' | 'map' | 'analyze' | 'more';

/**
 * 把应用主题镜像到 localStorage。
 * index.html 的首屏脚本会在 React 挂载前读取它决定底色，避免
 * 「系统夜间 + 应用浅色」时先黑一帧、再白一帧的闪屏。
 */
export const THEME_MIRROR_KEY = 'gp:themeMode';

function mirrorThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_MIRROR_KEY, mode);
  } catch {
    // localStorage 不可用（隐私模式等）：首屏脚本回退为跟随系统
  }
}

export type SubPageId =
  | 'enzyme'
  | 'primer'
  | 'align'
  | 'multialign'
  | 'orf'
  | 'settings'
  | 'codon'
  | 'aacode'
  | 'gibson'
  | 'dpni'
  | 'digest'
  | 'methyl'
  | 'plannotate';
export type DialogId =
  | null
  | 'goto'
  | 'edit'
  | 'feature'
  | 'more'
  | 'viewerSettings'
  | 'language';

export type HighlightSource =
  | 'none'
  | 'enzyme'
  | 'align'
  | 'search'
  | 'goto'
  | 'feature'
  /** 酶切反应表跳转：强制显示并加粗参与反应的酶 */
  | 'digest';

export type SearchLabelHit = LabelHit;
export type { SearchMode };

export interface SearchState {
  open: boolean;
  query: string;
  /** 搜索模式（DNA / 氨基酸 / 标签），默认 dna */
  mode: SearchMode;
  /** 命中起点（0-based）；标签模式为空 */
  hits: number[];
  /** 精确命中总数（可能大于 hits.length，表示被上限截断） */
  total: number;
  activeIndex: number;
  /** 单个命中的核酸长度（DNA = 查询长度；AA = 3×AA 长度；标签 = 0）。
   *  高亮消费端请优先用 hitLen 而不是 query.length（AA 模式两者不同）。 */
  hitLen: number;
  /** 与 hits 平行的读框标签（AA 模式 '+1'..'-3'；其它模式为 null） */
  frames: Array<string | null>;
  /** 标签模式的特征命中列表 */
  labelHits: SearchLabelHit[];
  /** 允许的错配数（≥0）；0 = 精确匹配 */
  maxMismatch: number;
  /** 搜索方向（DNA / AA 模式）：仅正向 / 仅反向 / 双向 */
  direction: SearchDirection;
  /** 框选范围（0-based 半开）；null = 全序列。打开搜索时从当前选区捕获，关闭后清除 */
  scope: Range | null;
  /** 与 hits 平行的错配替换位点（0-based 绝对坐标） */
  hitMismatches: number[][];
  /** 与 hits 平行的插入 / 缺失明细 */
  hitIndels: Array<{ missing: number; extra: number; at: number | null } | null>;
}

export interface MapLayers {
  features: boolean;
  primers: boolean;
  enzymes: boolean;
  labels: boolean;
}

export interface ConfirmState {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  destructive: boolean;
  onConfirm: (() => void) | null;
}

export interface ToastState {
  open: boolean;
  message: string;
  actionLabel?: string;
  onAction?: (() => void) | null;
}

export interface UiState {
  tab: TabId;
  subPage: SubPageId | null;
  themeMode: ThemeMode;
  language: Language;
  settings: AppSettings;
  selection: Selection;
  focusBase: number | null;
  highlightRange: Range | null;
  highlightSource: HighlightSource;
  /** 需要以「错配」颜色标出的碱基（0-based 绝对坐标，搜索 / 引物错配共用） */
  mismatchBases: number[];
  /** 酶切反应跳转后需要强制显示并加粗的酶名（大写） */
  enzymeEmphasis: string[];
  search: SearchState;
  dialog: DialogId;
  /** 多肽分析的目标选区（null = 关闭弹窗） */
  peptideRange: Range | null;
  editingFeatureId: string | null;
  /** 图谱页选中的特征/引物 id */
  selectedMapId: string | null;
  confirm: ConfirmState;
  toast: ToastState;
  /** 图谱拓扑覆盖（null = 跟随文档拓扑） */
  mapTopology: Topology | null;
  mapLayers: MapLayers;
  longSeqWarningAcknowledged: boolean;
  booted: boolean;
  /** 页面临时接管返回键（如文件页多选模式）；返回 true 表示已处理 */
  backAction: (() => boolean) | null;
  /**
   * 计算器页面的离开守卫。有未保存内容时返回 true 并弹二次确认；
   * 用户确认后调用 proceed() 继续导航。
   */
  leaveGuard: ((proceed: () => void) => boolean) | null;
}

export interface UiActions {
  boot: () => Promise<void>;
  setTab: (tab: TabId) => void;
  goSubPage: (page: SubPageId) => void;
  /** @returns true = 已被应用内消化；false = 交给系统（退出） */
  back: () => boolean;
  setThemeMode: (mode: ThemeMode) => void;
  setLanguage: (lang: Language) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
  setSeqView: (patch: Partial<SeqViewPrefs>) => void;
  setSelection: (range: Range | null) => void;
  setSelectionDragging: (dragging: boolean, handle: 'start' | 'end' | null) => void;
  clearSelection: () => void;
  setFocusBase: (base: number | null) => void;
  setHighlight: (range: Range | null, source: HighlightSource) => void;
  /** 酶切反应表「跳到序列」：框选片段，并强制显示 / 加粗参与反应的酶 */
  focusEnzymes: (range: Range, names: readonly string[]) => void;
  openSearch: () => void;
  closeSearch: () => void;
  setSearchQuery: (query: string) => void;
  /** 切换搜索模式（DNA / 氨基酸 / 标签），并用当前 query 重新计算命中 */
  setSearchMode: (mode: SearchMode) => void;
  /** 设置允许的错配数（≥0）并重算命中 */
  setSearchMaxMismatch: (max: number) => void;
  /** 设置搜索方向（仅正向 / 仅反向 / 双向）并重算命中 */
  setSearchDirection: (direction: SearchDirection) => void;
  setMismatchBases: (positions: number[]) => void;
  stepSearch: (delta: number) => void;
  setDialog: (dialog: DialogId) => void;
  closeDialog: () => void;
  /** 打开序列选区的多肽分析弹窗 */
  openPeptide: (range: Range) => void;
  closePeptide: () => void;
  setEditingFeature: (id: string | null) => void;
  setSelectedMapId: (id: string | null) => void;
  openConfirm: (input: Omit<ConfirmState, 'open'>) => void;
  closeConfirm: () => void;
  showToast: (input: Omit<ToastState, 'open'>) => void;
  dismissToast: () => void;
  setMapTopology: (topo: Topology | null) => void;
  toggleMapLayer: (layer: keyof MapLayers) => void;
  acknowledgeLongSeq: () => void;
  /** 注册/注销页面临时返回键处理（null = 注销） */
  setBackAction: (action: (() => boolean) | null) => void;
  /** 注册/注销计算器离开守卫（null = 注销） */
  setLeaveGuard: (guard: ((proceed: () => void) => boolean) | null) => void;
}

/** 搜索命中上限与扫描逻辑统一收敛在 core/search.ts（MAX_SEARCH_HITS） */

const EMPTY_SEARCH: SearchState = {
  open: false,
  query: '',
  mode: 'dna',
  hits: [],
  total: 0,
  activeIndex: 0,
  hitLen: 0,
  frames: [],
  labelHits: [],
  maxMismatch: 0,
  direction: 'both',
  scope: null,
  hitMismatches: [],
  hitIndels: [],
};

const initialSelection: Selection = { range: null, activeHandle: null, dragging: false };

export const useUiStore = create<UiState & UiActions>()((set, get) => ({
  tab: 'files',
  subPage: null,
  themeMode: 'system',
  language: 'zh',
  settings: createDefaultSettings(),
  selection: initialSelection,
  focusBase: null,
  highlightRange: null,
  highlightSource: 'none',
  mismatchBases: [],
  enzymeEmphasis: [],
  search: EMPTY_SEARCH,
  dialog: null,
  peptideRange: null,
  editingFeatureId: null,
  selectedMapId: null,
  confirm: { open: false, title: '', body: '', destructive: false, onConfirm: null },
  toast: { open: false, message: '' },
  mapTopology: null,
  // 默认只画特征/引物/标签；酶切位点由底部剪刀按钮按需打开
  mapLayers: { features: true, primers: true, enzymes: false, labels: true },
  longSeqWarningAcknowledged: false,
  booted: false,
  backAction: null,
  leaveGuard: null,

  boot: async () => {
    if (get().booted) {
      return;
    }
    let settings: AppSettings;
    try {
      settings = await loadSettings();
    } catch (err) {
      // IndexedDB 不可用（隐私模式/SSR）：应用照常可用，只是设置不持久化
      console.warn('[gp:uiStore] settings unavailable, using defaults', err);
      settings = createDefaultSettings();
    }
    applyI18nLanguage(settings.language);
    mirrorThemeMode(settings.themeMode);
    set({
      settings,
      themeMode: settings.themeMode,
      language: settings.language,
      booted: true,
    });
  },

  setTab: (tab) => {
    const state = get();
    if (tab === state.tab && state.subPage === null) {
      return;
    }
    if (state.leaveGuard !== null) {
      const proceed = (): void => {
        set({ leaveGuard: null });
        get().setTab(tab);
      };
      if (state.leaveGuard(proceed)) {
        return;
      }
    }
    useGpOverlayStore.getState().close();
    // 切 Tab 时退出搜索行与弹层，避免跨页残留
    set({
      tab,
      subPage: null,
      dialog: null,
      peptideRange: null,
      search: EMPTY_SEARCH,
      enzymeEmphasis: [],
    });
  },

  goSubPage: (page) => {
    const state = get();
    // 计算器等二级页之间的跳转同样要经过未保存守卫，避免绕过 setTab / back 的确认
    if (state.subPage !== null && state.subPage !== page && state.leaveGuard !== null) {
      const proceed = (): void => {
        set({ leaveGuard: null });
        get().goSubPage(page);
      };
      if (state.leaveGuard(proceed)) {
        return;
      }
    }
    set({ subPage: page, dialog: null });
  },

  back: () => {
    // 全局浮层优先级最高：有浮层时只关浮层，不连带退出子页/清选区
    if (useGpOverlayStore.getState().id !== null) {
      useGpOverlayStore.getState().close();
      return true;
    }
    const state = get();
    if (state.peptideRange !== null) {
      set({ peptideRange: null });
      return true;
    }
    if (state.confirm.open) {
      set({ confirm: { ...state.confirm, open: false, onConfirm: null } });
      return true;
    }
    if (state.dialog !== null) {
      set({ dialog: null, editingFeatureId: null });
      return true;
    }
    if (state.search.open) {
      set({ search: EMPTY_SEARCH });
      return true;
    }
    // 页面临时接管（文件页多选）：优先于主页面退出，返回键先退出多选
    if (state.backAction !== null && state.backAction()) {
      return true;
    }
    if (state.subPage !== null) {
      if (state.leaveGuard !== null) {
        const proceed = (): void => {
          set({ leaveGuard: null });
          get().back();
        };
        if (state.leaveGuard(proceed)) {
          return true;
        }
      }
      set({ subPage: null });
      return true;
    }
    if (state.selection.range !== null) {
      set({ selection: initialSelection });
      return true;
    }
    // 底部五个主页面（文件 / 序列 / 图谱 / 分析 / 设置）都算「根」，一律交给系统退出
    return false;
  },

  setThemeMode: (mode) => {
    const settings: AppSettings = { ...get().settings, themeMode: mode };
    mirrorThemeMode(mode);
    set({ themeMode: mode, settings });
    void saveSettings(settings);
  },

  setLanguage: (lang) => {
    applyI18nLanguage(lang);
    const settings: AppSettings = { ...get().settings, language: lang };
    set({ language: lang, settings, dialog: null });
    void saveSettings(settings);
  },

  updateSettings: (patch) => {
    const merged: AppSettings = { ...get().settings, ...patch };
    mirrorThemeMode(merged.themeMode);
    set({
      settings: merged,
      themeMode: merged.themeMode,
      language: merged.language,
    });
    applyI18nLanguage(merged.language);
    void saveSettings(merged);
  },

  resetSettings: () => {
    const defaults = createDefaultSettings();
    const keepLanguage = get().language;
    const next: AppSettings = { ...defaults, language: keepLanguage };
    mirrorThemeMode(next.themeMode);
    set({ settings: next, themeMode: next.themeMode });
    void saveSettings(next);
  },

  setSeqView: (patch) => {
    const merged: AppSettings = {
      ...get().settings,
      seqView: { ...get().settings.seqView, ...patch },
    };
    set({ settings: merged });
    void saveSettings(merged);
  },

  setSelection: (range) => {
    set({ selection: { range, activeHandle: null, dragging: false } });
  },

  setSelectionDragging: (dragging, handle) => {
    set((state) => ({ selection: { ...state.selection, dragging, activeHandle: handle } }));
  },

  clearSelection: () => {
    set({ selection: initialSelection });
  },

  setFocusBase: (base) => {
    set({ focusBase: base });
  },

  setHighlight: (range, source) => {
    // 高亮换了来源就不再强调上一次酶切反应的内切酶
    set({ highlightRange: range, highlightSource: source, enzymeEmphasis: [] });
  },

  focusEnzymes: (range, names) => {
    const emphasis = Array.from(
      new Set(names.map((name) => name.trim().toUpperCase()).filter((name) => name.length > 0)),
    );
    set({
      selection: { range: { start: range.start, end: range.end }, activeHandle: null, dragging: false },
      focusBase: range.start,
      highlightRange: { start: range.start, end: range.end },
      highlightSource: 'digest',
      enzymeEmphasis: emphasis,
    });
  },

  openSearch: () => {
    // 有框选时把搜索限定在选区内；范围在打开时捕获，关闭搜索后清除
    const range = get().selection.range;
    const start = range === null ? 0 : Math.min(range.start, range.end);
    const end = range === null ? 0 : Math.max(range.start, range.end);
    const scope = range !== null && end > start ? { start, end } : null;
    set((state) => ({ search: { ...state.search, open: true, scope } }));
  },

  closeSearch: () => {
    set({ search: EMPTY_SEARCH, mismatchBases: [] });
  },

  setMismatchBases: (positions) => {
    set({ mismatchBases: positions });
  },

  setSearchQuery: (query) => {
    const doc = useDocStore.getState().current;
    const current = get().search;
    const maxMismatch = current.maxMismatch;
    const direction = current.direction;
    const scope = current.scope;
    let mode = current.mode;

    // 粘贴「复制序列 → AA」时自动识别：清洗后含非 IUPAC 碱基或终止符 * → 氨基酸模式
    if (mode === 'dna') {
      const cleaned = normalizeDnaQuery(query);
      if (query.includes('*') || /[^ACGTRYSWKMBDHVN]/.test(cleaned)) {
        mode = 'aa';
      }
    }

    if (doc === null || query.trim().length === 0) {
      set({
        search: {
          open: true,
          query,
          mode,
          hits: [],
          total: 0,
          activeIndex: 0,
          hitLen: 0,
          frames: [],
          labelHits: [],
          maxMismatch,
          direction,
          scope,
          hitMismatches: [],
          hitIndels: [],
        },
        mismatchBases: [],
      });
      return;
    }
    if (mode === 'label') {
      const labelHits = labelFindAll(doc.features, query);
      set({
        search: {
          open: true,
          query,
          mode,
          hits: [],
          total: 0,
          activeIndex: 0,
          hitLen: 0,
          frames: [],
          labelHits,
          maxMismatch,
          direction,
          scope,
          hitMismatches: [],
          hitIndels: [],
        },
        mismatchBases: [],
      });
      return;
    }
    const approximate = maxMismatch > 0;
    // 有框选时只在该范围内搜索，命中坐标再平移回整条序列
    const searchable = scope === null ? doc.sequence : doc.sequence.slice(scope.start, scope.end);
    const offset = scope === null ? 0 : scope.start;
    const found =
      mode === 'aa'
        ? approximate
          ? aaApproxFindAll(searchable, query, maxMismatch, direction)
          : aaFindAll(searchable, query, direction)
        : approximate
          ? dnaApproxFindAll(searchable, query, maxMismatch, direction)
          : dnaFindAll(searchable, query, direction);
    const hits = found.hits as ApproxSequenceHit[];
    const hitMismatches = hits.map((h) =>
      Array.isArray(h.mismatches) ? h.mismatches.map((p) => p + offset) : [],
    );
    const hitIndels = hits.map((h) =>
      typeof h.missing === 'number'
        ? {
            missing: h.missing,
            extra: h.extra,
            at: h.indelAt === null ? null : h.indelAt + offset,
          }
        : null,
    );
    set({
      search: {
        open: true,
        query,
        mode,
        hits: hits.map((h) => h.start + offset),
        total: found.total,
        activeIndex: 0,
        hitLen: hits[0]?.length ?? 0,
        frames: hits.map((h) => h.frame),
        labelHits: [],
        maxMismatch,
        direction,
        scope,
        hitMismatches,
        hitIndels,
      },
      mismatchBases: hitMismatches[0] ?? [],
    });
  },

  setSearchMode: (mode) => {
    // 先落 mode 再用当前 query 重算，setSearchQuery 读取的正是新 mode
    set((state) => ({ search: { ...state.search, mode } }));
    get().setSearchQuery(get().search.query);
  },

  setSearchMaxMismatch: (max) => {
    const next = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
    if (next === get().search.maxMismatch) {
      return;
    }
    set((state) => ({ search: { ...state.search, maxMismatch: next } }));
    get().setSearchQuery(get().search.query);
  },

  setSearchDirection: (direction) => {
    if (direction === get().search.direction) {
      return;
    }
    set((state) => ({ search: { ...state.search, direction } }));
    get().setSearchQuery(get().search.query);
  },

  stepSearch: (delta) => {
    const state = get().search;
    const total = state.hits.length;
    if (total === 0) {
      set({ search: { ...state, activeIndex: 0 }, mismatchBases: [] });
      return;
    }
    const next = (state.activeIndex + delta + total) % total;
    set({
      search: { ...state, activeIndex: next },
      mismatchBases: state.hitMismatches[next] ?? [],
    });
  },

  setDialog: (dialog) => {
    set({ dialog });
  },

  closeDialog: () => {
    set({ dialog: null, editingFeatureId: null });
  },

  openPeptide: (range) => {
    set({ peptideRange: range });
  },

  closePeptide: () => {
    set({ peptideRange: null });
  },

  setEditingFeature: (id) => {
    if (id === null) {
      set({ editingFeatureId: null, dialog: null });
      return;
    }
    set({ editingFeatureId: id, dialog: 'feature' });
  },

  setSelectedMapId: (id) => {
    set({ selectedMapId: id });
  },

  openConfirm: (input) => {
    set({ confirm: { ...input, open: true } });
  },

  closeConfirm: () => {
    set({ confirm: { open: false, title: '', body: '', destructive: false, onConfirm: null } });
  },

  showToast: (input) => {
    set({ toast: { ...input, open: true } });
  },

  dismissToast: () => {
    set({ toast: { open: false, message: '' } });
  },

  setMapTopology: (topo) => {
    set({ mapTopology: topo });
  },

  toggleMapLayer: (layer) => {
    const layers = get().mapLayers;
    set({ mapLayers: { ...layers, [layer]: !layers[layer] } });
  },

  acknowledgeLongSeq: () => {
    set({ longSeqWarningAcknowledged: true });
  },

  setBackAction: (action) => {
    set({ backAction: action });
  },

  setLeaveGuard: (guard) => {
    set({ leaveGuard: guard });
  },
}));

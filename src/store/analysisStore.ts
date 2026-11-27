/**
 * 分析 store（ARCHITECTURE §7.3）：酶库筛选 + 位点缓存 + 引物参数/结果 + 比对状态。
 *
 * 失效策略（§7.5）：
 * - 位点缓存以 `docId + updatedAt + seqLength` 为 key，文档一变即重算
 * - 引物结果由页面在参数变化（防抖 500 ms）后主动调用 `designFor`
 * - 比对始终走 Worker（不可用时自动降级主线程）
 */
import { create } from 'zustand';

import { DEFAULT_MAX_SITES_PER_ENZYME, countSitesForEnzyme, findEnzymeSites } from '../core/enzymes';
import { DEFAULT_PRIMER_PARAMS, designPrimers } from '../core/primers';
import { DEFAULT_TM_OPTIONS } from '../core/tm';
import { ENZYMES } from '../data/enzymes';
import type {
  AlignResult,
  AppSettings,
  EnzymeSite,
  PrimerDesignResult,
  PrimerParams,
  Range,
  TmOptions,
} from '../types';
import { largeEnzymeScanInWorker, alignInWorker } from '../workers/analysisClient';
import { useDocStore } from './docStore';

/** 主线程同步扫描上限（超过走 Worker，ARCHITECTURE §7.5） */
const SYNC_SCAN_LIMIT = 50_000;

/**
 * 未手动选酶时，序列/图谱轨道默认显示「位点数最多的前 8 个酶」。
 * 用固定数量而不是「全部」，既避免轨道变成噪音，也让页面上的计数文案有确定含义。
 */
export const DEFAULT_TRACK_ENZYME_COUNT = 8;

/** 取默认轨道酶名：有位点、按位点数降序、同数按名称 */
export function pickDefaultTrackEnzymes(
  sitesByEnzyme: Record<string, EnzymeSite[]>,
  count: number = DEFAULT_TRACK_ENZYME_COUNT,
): string[] {
  return Object.entries(sitesByEnzyme)
    .filter(([, sites]) => sites.length > 0)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, Math.max(1, count))
    .map(([name]) => name);
}

export interface AlignQuery {
  fileName: string;
  sequence: string;
  len: number;
}

export type AlignStatus = 'idle' | 'running' | 'ok' | 'nomatch' | 'error';

export interface AnalysisState {
  /** 启动时一次性加载的 428 条酶 */
  enzymesLoaded: boolean;
  enzymeSet: 'common' | 'all';
  myEnzymes: string[];
  enzymeQuery: string;
  hideZeroSites: boolean;
  uniqueOnly: boolean;
  /** 序列/图谱轨道上显示的酶 */
  selectedEnzymes: string[];
  sitesKey: string | null;
  sitesByEnzyme: Record<string, EnzymeSite[]>;
  /** 酶名 → 精确位点数（可能大于 sitesByEnzyme 里的数组长度，表示被上限截断） */
  siteTotals: Record<string, number>;
  sitesComputing: boolean;
  primerParams: PrimerParams;
  primerRegion: Range | null;
  primerResult: PrimerDesignResult | null;
  primerComputing: boolean;
  alignQuery: AlignQuery | null;
  alignResult: AlignResult | null;
  alignStatus: AlignStatus;
  alignError: string | null;
  alignDiffIndex: number;
}

export interface AnalysisActions {
  syncFromSettings: (settings: AppSettings) => void;
  ensureSites: (force?: boolean) => Promise<void>;
  /** 清除位点计算结果缓存（下次进入相关页面会重新计算） */
  clearSitesCache: () => void;
  setEnzymeQuery: (query: string) => void;
  setEnzymeSet: (set: 'common' | 'all') => void;
  setHideZeroSites: (hide: boolean) => void;
  setUniqueOnly: (unique: boolean) => void;
  toggleSelectedEnzyme: (name: string) => void;
  clearSelectedEnzymes: () => void;
  setPrimerParams: (patch: Partial<PrimerParams>) => void;
  resetPrimerParams: () => void;
  setPrimerRegion: (region: Range | null) => void;
  designFor: (region: Range, tmOpts?: TmOptions) => PrimerDesignResult | null;
  clearPrimerResult: () => void;
  setAlignQuery: (query: AlignQuery | null) => void;
  runAlign: () => Promise<void>;
  resetAlign: () => void;
  setAlignDiffIndex: (index: number) => void;
}

/** 位点缓存 key（文档内容变化 → 失效） */
function sitesKeyOf(doc: { id: string; updatedAt: number; seqLength: number }): string {
  return `${doc.id}:${doc.updatedAt}:${doc.seqLength}`;
}

export const useAnalysisStore = create<AnalysisState & AnalysisActions>()((set, get) => ({
  enzymesLoaded: ENZYMES.length > 0,
  enzymeSet: 'common',
  myEnzymes: [],
  enzymeQuery: '',
  hideZeroSites: false,
  uniqueOnly: false,
  selectedEnzymes: [],
  sitesKey: null,
  sitesByEnzyme: {},
  siteTotals: {},
  sitesComputing: false,
  primerParams: { ...DEFAULT_PRIMER_PARAMS },
  primerRegion: null,
  primerResult: null,
  primerComputing: false,
  alignQuery: null,
  alignResult: null,
  alignStatus: 'idle',
  alignError: null,
  alignDiffIndex: 0,

  syncFromSettings: (settings) => {
    set({
      enzymeSet: settings.enzymeSet,
      myEnzymes: [...settings.myEnzymes],
      primerParams: { ...settings.primerParams },
    });
  },

  ensureSites: async (force) => {
    const doc = useDocStore.getState().current;
    if (doc === null) {
      return;
    }
    const key = sitesKeyOf(doc);
    if (force !== true && get().sitesKey === key) {
      return;
    }
    set({ sitesComputing: true });
    try {
      const enzymes = ENZYMES;
      let map: Map<string, EnzymeSite[]>;
      if (doc.seqLength > SYNC_SCAN_LIMIT) {
        map = await largeEnzymeScanInWorker(doc.sequence, enzymes, doc.topology);
      } else {
        map = findEnzymeSites(doc.sequence, enzymes, doc.topology);
      }
      const record: Record<string, EnzymeSite[]> = {};
      const totals: Record<string, number> = {};
      for (const [name, sites] of map) {
        record[name] = sites;
        if (sites.length >= DEFAULT_MAX_SITES_PER_ENZYME) {
          // 被上限截断：跑一次「只计数」扫描拿到真实总数，UI 才能显示 500+
          const enzyme = enzymes.find((candidate) => candidate.name === name);
          totals[name] =
            enzyme === undefined
              ? sites.length
              : Math.max(countSitesForEnzyme(doc.sequence, enzyme, doc.topology), sites.length);
        } else {
          totals[name] = sites.length;
        }
      }
      set({ sitesByEnzyme: record, siteTotals: totals, sitesKey: key, sitesComputing: false });
    } catch (err) {
      console.error('[gp:analysisStore] enzyme scan failed', err);
      set({ sitesComputing: false, sitesKey: key, sitesByEnzyme: {}, siteTotals: {} });
    }
  },

  setEnzymeQuery: (query) => {
    set({ enzymeQuery: query });
  },

  setEnzymeSet: (enzymeSet) => {
    set({ enzymeSet });
  },

  setHideZeroSites: (hideZeroSites) => {
    set({ hideZeroSites });
  },

  setUniqueOnly: (uniqueOnly) => {
    set({ uniqueOnly });
  },

  toggleSelectedEnzyme: (name) => {
    const current = get().selectedEnzymes;
    set({
      selectedEnzymes: current.includes(name)
        ? current.filter((n) => n !== name)
        : [...current, name],
    });
  },

  clearSitesCache: () => {
    set({
      sitesKey: null,
      sitesByEnzyme: {},
      siteTotals: {},
      sitesComputing: false,
    });
  },

  clearSelectedEnzymes: () => {
    set({ selectedEnzymes: [] });
  },

  setPrimerParams: (patch) => {
    set({ primerParams: { ...get().primerParams, ...patch } });
  },

  resetPrimerParams: () => {
    set({ primerParams: { ...DEFAULT_PRIMER_PARAMS } });
  },

  setPrimerRegion: (region) => {
    set({ primerRegion: region });
  },

  designFor: (region, tmOpts) => {
    const doc = useDocStore.getState().current;
    if (doc === null) {
      set({ primerResult: null, primerRegion: region });
      return null;
    }
    set({ primerComputing: true, primerRegion: region });
    try {
      const result = designPrimers({
        seq: doc.sequence,
        topo: doc.topology,
        region,
        params: get().primerParams,
        tmOpts: tmOpts ?? DEFAULT_TM_OPTIONS,
      });
      set({ primerResult: result, primerComputing: false });
      return result;
    } catch (err) {
      console.error('[gp:analysisStore] primer design failed', err);
      set({ primerResult: null, primerComputing: false });
      return null;
    }
  },

  clearPrimerResult: () => {
    set({ primerResult: null });
  },

  setAlignQuery: (query) => {
    set({ alignQuery: query, alignResult: null, alignStatus: 'idle', alignError: null });
  },

  runAlign: async () => {
    const doc = useDocStore.getState().current;
    const query = get().alignQuery;
    if (doc === null) {
      set({ alignStatus: 'error', alignError: 'err.align.noDoc' });
      return;
    }
    if (query === null) {
      set({ alignStatus: 'error', alignError: 'err.align.noQuery' });
      return;
    }
    set({ alignStatus: 'running', alignError: null, alignResult: null, alignDiffIndex: 0 });
    try {
      const result = await alignInWorker(doc.sequence, query.sequence, doc.topology);
      if (result === null) {
        set({ alignStatus: 'nomatch', alignResult: null });
        return;
      }
      set({ alignStatus: 'ok', alignResult: result });
    } catch (err) {
      console.error('[gp:analysisStore] align failed', err);
      set({ alignStatus: 'error', alignError: 'err.fatal.unknown' });
    }
  },

  resetAlign: () => {
    set({
      alignQuery: null,
      alignResult: null,
      alignStatus: 'idle',
      alignError: null,
      alignDiffIndex: 0,
    });
  },

  setAlignDiffIndex: (alignDiffIndex) => {
    set({ alignDiffIndex });
  },
}));

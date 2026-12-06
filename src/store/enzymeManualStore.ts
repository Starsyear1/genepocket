/**
 * 内切酶说明书（PDF）本地记录。
 *
 * - 厂家官网下载 / 用户 PDF 导入的副本统一落到
 *   Android/data/cn.genepocket.app/files/manuals（免存储权限）
 * - 这里记录「酶名 → 说明书文件」，用于：
 *   · 下载按钮变成「查看」（避免重复下载）
 *   · 详情页直接打开 PDF
 */
import { create } from 'zustand';

export interface EnzymeManual {
  /** 酶名（原始大小写） */
  enzyme: string;
  /** App 专属目录里的绝对路径 */
  path: string;
  fileName: string;
  /** vendor = 官网下载，import = 用户 PDF 导入 */
  source: 'vendor' | 'import';
  /** 官网下载时的 PDF 链接（用于按钮切换成「查看」） */
  url: string | null;
  /** 供应商（NEB / Thermo / Takara / Yugong） */
  supplier?: string;
  /** 产品形态（LightNing / ADCF / HF / 常规…） */
  variant?: string;
  /** 规格说明（如 500 U（50 rxns）） */
  spec?: string;
  addedAt: number;
}

interface ManualState {
  manuals: Record<string, EnzymeManual[]>;
  add: (manual: Omit<EnzymeManual, 'addedAt'>) => void;
  removeByPath: (enzyme: string, path: string) => void;
  reset: () => void;
}

const KEY = 'gp.enzymeManuals.v1';

function load(): Record<string, EnzymeManual[]> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, EnzymeManual[]> = {};
    for (const [enzyme, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) {
        continue;
      }
      const list = value.filter(
        (item): item is EnzymeManual =>
          item !== null &&
          typeof item === 'object' &&
          typeof (item as EnzymeManual).path === 'string' &&
          typeof (item as EnzymeManual).fileName === 'string',
      );
      if (list.length > 0) {
        out[enzyme] = list;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function save(manuals: Record<string, EnzymeManual[]>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(manuals));
  } catch {
    // ignore
  }
}

export const useEnzymeManualStore = create<ManualState>((set, get) => ({
  manuals: load(),
  add: (manual) => {
    const key = manual.enzyme;
    const current = get().manuals[key] ?? [];
    // 同一供应商 + 产品形态只保留最新一份（重新下载 / 重新导入时替换旧记录）
    const next = current.filter(
      (item) =>
        item.path !== manual.path &&
        !(
          manual.supplier !== undefined &&
          manual.variant !== undefined &&
          item.supplier === manual.supplier &&
          item.variant === manual.variant
        ),
    );
    next.push({ ...manual, addedAt: Date.now() });
    set({ manuals: { ...get().manuals, [key]: next } });
  },
  removeByPath: (enzyme, path) => {
    const current = get().manuals[enzyme] ?? [];
    const next = current.filter((item) => item.path !== path);
    const manuals = { ...get().manuals };
    if (next.length === 0) {
      delete manuals[enzyme];
    } else {
      manuals[enzyme] = next;
    }
    set({ manuals });
  },
  reset: () => set({ manuals: {} }),
}));

useEnzymeManualStore.subscribe((state) => save(state.manuals));

/** 某酶的说明书列表（大小写不敏感） */
export function manualsFor(enzyme: string): EnzymeManual[] {
  const all = useEnzymeManualStore.getState().manuals;
  const key = Object.keys(all).find((name) => name.toUpperCase() === enzyme.toUpperCase());
  return key === undefined ? [] : all[key];
}

/** 某 PDF 链接是否已下载过 */
export function manualForUrl(enzyme: string, url: string): EnzymeManual | null {
  return manualsFor(enzyme).find((item) => item.url === url) ?? null;
}

/**
 * 查该酶在指定供应商 / 产品形态下已保存的说明书。
 * 优先按供应商 + 形态匹配，其次按 PDF 链接，最后兼容旧记录（按文件名）。
 */
export function manualFor(
  enzyme: string,
  supplier: string,
  variant: string,
  url?: string | null,
): EnzymeManual | null {
  const list = manualsFor(enzyme);
  const byVariant = list.find(
    (item) => item.supplier === supplier && item.variant === variant,
  );
  if (byVariant !== undefined) {
    return byVariant;
  }
  if (url !== undefined && url !== null && url.length > 0) {
    const byUrl = list.find((item) => item.url === url);
    if (byUrl !== undefined) {
      return byUrl;
    }
  }
  // 旧版本记录没有 supplier / variant，按文件名兜底
  return (
    list.find(
      (item) =>
        item.supplier === undefined &&
        item.fileName.toLowerCase().includes(enzyme.toLowerCase()) &&
        (variant.length === 0 || item.fileName.toLowerCase().includes(variant.toLowerCase())),
    ) ?? null
  );
}

export default useEnzymeManualStore;

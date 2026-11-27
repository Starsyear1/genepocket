/**
 * 每个内切酶的供应商网页 / 网页摘录（可编辑，localStorage 持久化）。
 *
 * 内置数据（GenePad）：
 *   - NEB / Thermo / Takara：产品记录与产品页 URL（见 data/enzymeVendors.ts）
 *   - 愚公生物：官网限制酶列表页（无内置产品记录，用户可编辑/粘贴解析）
 *
 * 支持：
 *   - 每个酶多个供应商 URL
 *   - 供应商网页读取（应用内 WebView）或手动粘贴 → 解析（enzymePageParser）
 *   - 停产标记（仅作为供应商数据保存，不影响酶的显示）
 */
import { create } from 'zustand';

import {
  defaultVendor,
  hasVendorData,
  vendorProductsFor,
  vendorUrls,
} from '../data/enzymeVendors';
import type { ParsedEnzymePage } from '../core/enzymePageParser';

export type SupplierName = 'NEB' | 'Thermo' | 'Takara' | 'Yugong';

export const SUPPLIER_NAMES: readonly SupplierName[] = ['NEB', 'Thermo', 'Takara', 'Yugong'];

export interface SupplierEntry {
  supplier: SupplierName;
  /** 供应商产品页 URL（可多个） */
  urls: string[];
  /** 从供应商网页读取 / 手动粘贴的文本摘录 */
  text: string;
  /** 供应商页面识别到的停产标记 */
  discontinued: boolean;
  /** 最近一次粘贴解析结果（可编辑保存） */
  parsed: ParsedEnzymePage | null;
  updatedAt: number;
  /** 用户是否手动改过（false = 内置默认） */
  custom: boolean;
}

interface SupplierState {
  overrides: Record<string, SupplierEntry>;
  setEntry: (
    name: string,
    entry: Pick<SupplierEntry, 'supplier' | 'urls' | 'text' | 'discontinued' | 'parsed'>,
  ) => void;
  setText: (name: string, text: string) => void;
  setUrls: (name: string, urls: string[]) => void;
  reset: (name: string) => void;
}

const KEY = 'gp.enzymeSupplier.v1';

function isSupplier(value: unknown): value is SupplierName {
  return value === 'NEB' || value === 'Thermo' || value === 'Takara' || value === 'Yugong';
}

/** 兼容旧版 { url: string } → { urls: string[] } */
function migrateEntry(raw: unknown): SupplierEntry | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const urls: string[] = [];
  if (Array.isArray(item.urls)) {
    for (const url of item.urls) {
      if (typeof url === 'string' && url.trim().length > 0) {
        urls.push(url.trim());
      }
    }
  }
  if (typeof item.url === 'string' && item.url.trim().length > 0 && !urls.includes(item.url.trim())) {
    urls.unshift(item.url.trim());
  }
  return {
    supplier: isSupplier(item.supplier) ? item.supplier : 'NEB',
    urls,
    text: typeof item.text === 'string' ? item.text : '',
    discontinued: item.discontinued === true,
    parsed: (item.parsed as ParsedEnzymePage | null | undefined) ?? null,
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    custom: item.custom !== false,
  };
}

function load(): Record<string, SupplierEntry> {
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
    const out: Record<string, SupplierEntry> = {};
    for (const [name, value] of Object.entries(parsed)) {
      const entry = migrateEntry(value);
      if (entry !== null) {
        out[name] = entry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function save(overrides: Record<string, SupplierEntry>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(overrides));
  } catch {
    // ignore
  }
}

/** 默认供应商：优先选 GenePad 内置有产品记录的一家 */
function pickDefaultSupplier(name: string): SupplierName {
  if (hasVendorData(name)) {
    return defaultVendor(name);
  }
  return 'NEB';
}

function searchUrl(name: string, supplier: SupplierName): string {
  const q = encodeURIComponent(name);
  if (supplier === 'Thermo') {
    return `https://www.thermofisher.com/search/results?query=${q}&focusarea=Search%20All`;
  }
  if (supplier === 'Takara') {
    return 'https://www.takarabiomed.com.cn/Products/ProductsList?menuId=56';
  }
  if (supplier === 'Yugong') {
    return 'https://best-enzymes.com/cms/LightNingxianzhixingneiqiemei.html';
  }
  return `https://www.neb.com/en-us/search?query=${q}`;
}

/** 内置默认 URL 列表（可被用户覆盖） */
export function defaultSupplierUrls(name: string, supplier: SupplierName): string[] {
  const products = vendorProductsFor(name, supplier);
  const fromProducts = [...new Set(products.map((product) => product.url).filter((url) => url.length > 0))];
  if (fromProducts.length > 0) {
    return fromProducts;
  }
  return [searchUrl(name, supplier)];
}

/** 取默认的第一条 URL（兼容旧调用） */
export function defaultSupplierUrl(name: string, supplier: SupplierName): string {
  return defaultSupplierUrls(name, supplier)[0] ?? searchUrl(name, supplier);
}

/** 取某酶的最终供应商条目（override > 内置默认） */
export function getSupplierEntry(name: string): SupplierEntry {
  const override = useEnzymeSupplierStore.getState().overrides[name];
  if (override !== undefined) {
    return override;
  }
  const supplier = pickDefaultSupplier(name);
  return {
    supplier,
    urls: defaultSupplierUrls(name, supplier),
    text: '',
    discontinued: false,
    parsed: null,
    updatedAt: 0,
    custom: false,
  };
}

/** 内置产品页 URL（管理页展示用） */
export function builtinUrls(name: string): string[] {
  return vendorUrls(name);
}

export const useEnzymeSupplierStore = create<SupplierState>((set, get) => ({
  overrides: load(),
  setEntry: (name, entry) =>
    set({
      overrides: {
        ...get().overrides,
        [name]: { ...entry, updatedAt: Date.now(), custom: true },
      },
    }),
  setText: (name, text) => {
    const current = getSupplierEntry(name);
    set({
      overrides: {
        ...get().overrides,
        [name]: { ...current, text, updatedAt: Date.now(), custom: true },
      },
    });
  },
  setUrls: (name, urls) => {
    const current = getSupplierEntry(name);
    set({
      overrides: {
        ...get().overrides,
        [name]: { ...current, urls, updatedAt: Date.now(), custom: true },
      },
    });
  },
  reset: (name) => {
    const overrides = { ...get().overrides };
    delete overrides[name];
    set({ overrides });
  },
}));

useEnzymeSupplierStore.subscribe((state) => save(state.overrides));

export default useEnzymeSupplierStore;

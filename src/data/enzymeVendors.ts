/**
 * 内切酶供应商产品数据（NEB / Thermo / Takara / 愚公生物）。
 *
 * 内置字段：产品名 / 类型 / 货号 / Buffer 活性 / 热失活 / 甲基化 /
 * 反应时间与温度 / 规格 / 目录价 / 单次反应价格 / 产品页 URL / 说明书 PDF。
 *
 * 查找规则：
 * - 优先精确匹配酶名（大小写不敏感）
 * - 找不到时匹配「基础名 + 后缀」的变体，例如 BsaI → BsaI-HFv2、BsmBI → BsmBI-v2
 */
import { getLanguage } from '../i18n';
import raw from './enzymeVendors.json';
import yugongRaw from './yugongEnzymes.json';

export type VendorName = 'NEB' | 'Thermo' | 'Takara' | 'Yugong';

export interface VendorBuffer {
  name: string;
  activity: string;
}

export interface VendorProduct {
  formName: string;
  productType: string;
  catalogNumber: string;
  buffers: VendorBuffer[];
  heatInactivation: string;
  methylation: string;
  reactionTime: string;
  reactionTemperature: string;
  spec: string;
  catalogPrice: string;
  pricePerReaction: string;
  url: string;
  /** 愚公生物：说明书 PDF / SDS PDF */
  pdfUrl?: string;
  sdsUrl?: string;
}

type VendorKey = 'neb' | 'thermo' | 'takara';

const VENDOR_LABEL: Record<VendorKey, VendorName> = {
  neb: 'NEB',
  thermo: 'Thermo',
  takara: 'Takara',
};

const RAW = raw as unknown as Record<VendorKey, VendorProduct[]>;

/** 愚公生物产品（抓取自 ybiolab.com 产品页） */
interface YugongRaw {
  name: string;
  category: string;
  url: string;
  catalogs: string[];
  specs: string[];
  prices: string[];
  /** 酶浓度，如 "10 U/μl"；用于把 U 规格换算成反应数 */
  concentration: string;
  isoschizomer: string;
  recognition: string;
  manualPdf: string;
  sdsPdf: string;
  reactionTemp: string;
  reactionTime: string;
  buffer: string;
  inactivation: string;
  methylation: string;
}

const YUGONG_CATEGORY_LABEL: Record<string, string> = {
  'LightNing® 限制性内切酶': 'LightNing®',
  '常规限制性内切酶': '常规',
  'ADCF 限制性内切酶': 'ADCF',
  'GMP Grade 限制性内切酶': 'GMP Grade',
  '切刻内切酶': '切刻',
  'RNA 内切酶': 'RNA',
  '归位内切酶': '归位',
};

/** 去掉商品名前缀，得到酶名（用于与本地酶库匹配） */
function yugongEnzymeName(name: string): string {
  return name
    .replace(/^LightNing[®\s]*/i, '')
    .replace(/^ADCF\s*/i, '')
    .replace(/^GMP\s*Grade\s*/i, '')
    .trim();
}

/**
 * 愚公商品名 → 主名 + 别名。
 * 抓取页里常见「BsmBI (Esp3I)」「EcoRI, ADCF」「BsmBI v2」等写法，
 * 分别归一到本地酶库里的 BsmBI / Esp3I / EcoRI；Sgel 是 SgeI 的拼写错误。
 */
function yugongEnzymeNames(name: string): string[] {
  const base = yugongEnzymeName(name)
    .replace(/[,，]\s*(ADCF|GMP\s*Grade)\s*$/i, '')
    .replace(/\s+v\d+(?:\.\d+)*$/i, '')
    .trim();
  const out: string[] = [];
  const paren = /^(.*?)\s*[（(]([^）)]+)[)）]\s*$/.exec(base);
  if (paren !== null) {
    const outer = paren[1].trim();
    const inner = paren[2].trim();
    if (outer.length > 0) {
      out.push(outer);
    }
    if (inner.length > 0) {
      out.push(inner);
    }
  } else {
    out.push(base);
  }
  const fixed = out.map((item) => (/^Sgel$/i.test(item) ? 'SgeI' : item));
  return [...new Set(fixed.filter((item) => item.length > 0))];
}

/**
 * 愚公规格 → 反应数。
 * - "600 rxns"：直接就是反应数（1 次反应用 1 μL 酶）；
 * - "500 U"：按产品组成里的酶浓度换算，如 500 U ÷ 10 U/μL = 50 次反应。
 */
function yugongSpec(spec: string, concentration: string): { label: string; reactions: number } {
  const rxns = /(\d[\d,]*)\s*rxns?/i.exec(spec);
  if (rxns !== null) {
    const reactions = Number.parseInt(rxns[1].replace(/,/g, ''), 10);
    if (Number.isFinite(reactions) && reactions > 0) {
      return { label: `${reactions} rxns（${reactions} μL）`, reactions };
    }
  }
  const units = /(\d[\d,]*)\s*U\b/i.exec(spec);
  const conc = /(\d+(?:\.\d+)?)\s*U\s*\/\s*[μu]L/i.exec(concentration);
  if (units !== null && conc !== null) {
    const unitValue = Number.parseInt(units[1].replace(/,/g, ''), 10);
    const concValue = Number.parseFloat(conc[1]);
    if (Number.isFinite(unitValue) && Number.isFinite(concValue) && unitValue > 0 && concValue > 0) {
      const reactions = Math.round(unitValue / concValue);
      return { label: `${spec.trim()}（${reactions} rxns）`, reactions };
    }
  }
  return { label: spec, reactions: 0 };
}

function parsePriceNumber(text: string): number {
  const cleaned = text.replace(/,/g, '').replace(/[^\d.]/g, '');
  const value = Number.parseFloat(cleaned);
  return Number.isFinite(value) ? value : 0;
}

function mapYugong(item: YugongRaw): VendorProduct[] {
  const formName = yugongEnzymeNames(item.name)[0] ?? '';
  const label = YUGONG_CATEGORY_LABEL[item.category] ?? item.category;
  const count = Math.max(item.catalogs.length, item.specs.length, item.prices.length, 1);
  const out: VendorProduct[] = [];
  for (let i = 0; i < count; i += 1) {
    const rawSpec = item.specs[i] ?? item.specs[0] ?? '';
    const rawPrice = item.prices[i] ?? item.prices[0] ?? '';
    const { label: specLabel, reactions } = yugongSpec(rawSpec, item.concentration);
    const priceValue = parsePriceNumber(rawPrice);
    const perReaction =
      reactions > 0 && priceValue > 0
        ? `¥${(priceValue / reactions).toFixed(2)}/${getLanguage() === 'en' ? 'rxn' : '反应'}`
        : '';
    out.push({
      formName,
      productType: label,
      catalogNumber: item.catalogs[i] ?? item.catalogs[0] ?? '',
      buffers: item.buffer.length > 0 ? [{ name: item.buffer, activity: '100%' }] : [],
      heatInactivation: item.inactivation,
      methylation: item.methylation,
      reactionTime: item.reactionTime,
      reactionTemperature: item.reactionTemp,
      spec: specLabel,
      catalogPrice: rawPrice,
      pricePerReaction: perReaction,
      // 愚公官网的 /index.php/cms/ 与 /cms/ 等价，统一成后者便于阅读
      url: item.url.replace('/index.php/cms/', '/cms/'),
      pdfUrl: item.manualPdf,
      sdsUrl: item.sdsPdf,
    });
  }
  return out;
}

export const VENDOR_NAMES: readonly VendorName[] = ['NEB', 'Thermo', 'Takara', 'Yugong'];

function emptyRecord(): Record<VendorName, VendorProduct[]> {
  return { NEB: [], Thermo: [], Takara: [], Yugong: [] };
}

const INDEX = new Map<string, Record<VendorName, VendorProduct[]>>();

/** Takara 快切酶（QuickCut）与常规酶同名，去掉前缀后并入同一酶 */
function vendorAliases(vendor: VendorKey, formName: string): string[] {
  const base = formName.trim();
  if (base.length === 0) {
    return [];
  }
  if (vendor === 'takara') {
    const stripped = base.replace(/^QuickCut\s*/i, '').trim();
    return stripped.length > 0 && stripped !== base ? [base, stripped] : [base];
  }
  return [base];
}

for (const key of Object.keys(VENDOR_LABEL) as VendorKey[]) {
  for (const product of RAW[key] ?? []) {
    for (const formName of vendorAliases(key, product.formName ?? '')) {
      const name = formName.toUpperCase();
      let entry = INDEX.get(name);
      if (entry === undefined) {
        entry = emptyRecord();
        INDEX.set(name, entry);
      }
      entry[VENDOR_LABEL[key]].push(product);
    }
  }
}

// 愚公生物（best-enzymes.com 抓取）：同一产品多个规格 → 多条记录，展示层再合并
for (const item of yugongRaw as unknown as YugongRaw[]) {
  const names = yugongEnzymeNames(item.name);
  if (names.length === 0) {
    continue;
  }
  for (const product of mapYugong(item)) {
    // 主名与括号内别名都建立索引（BsmBI / Esp3I → 同一产品）
    for (const candidate of names) {
      const name = candidate.trim().toUpperCase();
      let entry = INDEX.get(name);
      if (entry === undefined) {
        entry = emptyRecord();
        INDEX.set(name, entry);
      }
      entry.Yugong.push(product);
    }
  }
}

/** 取某酶在全部供应商下的产品记录 */
export function vendorProducts(name: string): Record<VendorName, VendorProduct[]> {
  const key = name.trim().toUpperCase();
  const out = emptyRecord();
  const pushUnique = (vendor: VendorName, items: readonly VendorProduct[]): void => {
    for (const item of items) {
      const exists = out[vendor].some(
        (candidate) =>
          candidate.catalogNumber === item.catalogNumber &&
          candidate.productType === item.productType &&
          candidate.url === item.url,
      );
      if (!exists) {
        out[vendor].push(item);
      }
    }
  };

  const exact = INDEX.get(key);
  if (exact !== undefined) {
    for (const vendor of VENDOR_NAMES) {
      pushUnique(vendor, exact[vendor]);
    }
  }
  // 变体（BsaI → BsaI-HFv2、BsmBI → BsmBI-v2）也并入同一酶
  const prefix = `${key}-`;
  for (const [form, record] of INDEX) {
    if (form === key || !form.startsWith(prefix)) {
      continue;
    }
    for (const vendor of VENDOR_NAMES) {
      pushUnique(vendor, record[vendor]);
    }
  }
  return out;
}

/** 某酶在指定供应商下的产品记录 */
export function vendorProductsFor(name: string, vendor: VendorName): VendorProduct[] {
  return vendorProducts(name)[vendor];
}

/**
 * 某酶跨供应商的最低单次反应价格（¥/反应）。
 * vendors 传入时只统计其中的供应商（null / 省略 = 全部供应商）；
 * 没有价格数据返回 null。
 */
export function cheapestReactionPrice(
  name: string,
  vendors: readonly VendorName[] | null = null,
): number | null {
  const list = vendorReactionPrices(name);
  if (vendors === null) {
    return list[0]?.price ?? null;
  }
  const allowed = new Set(vendors);
  for (const item of list) {
    if (allowed.has(item.vendor)) {
      return item.price;
    }
  }
  return null;
}

const VENDOR_PRICE_CACHE = new Map<string, VendorReactionPrice[]>();

/** 某供应商下该酶的最低单次反应价（¥），用于酶列表的价格标注 */
export interface VendorReactionPrice {
  vendor: VendorName;
  price: number;
}

/**
 * 各供应商的最低单次反应价（同一酶不同规格取最便宜的一档），
 * 只返回有价格数据的供应商，按价格从低到高排序。
 */
export function vendorReactionPrices(name: string): VendorReactionPrice[] {
  const key = name.trim().toUpperCase();
  const cached = VENDOR_PRICE_CACHE.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const record = vendorProducts(key);
  const out: VendorReactionPrice[] = [];
  for (const vendor of VENDOR_NAMES) {
    let best = 0;
    for (const product of record[vendor]) {
      const value = parsePriceNumber(product.pricePerReaction ?? '');
      if (value > 0 && (best === 0 || value < best)) {
        best = value;
      }
    }
    if (best > 0) {
      out.push({ vendor, price: best });
    }
  }
  out.sort((a, b) => a.price - b.price);
  VENDOR_PRICE_CACHE.set(key, out);
  return out;
}

/** 是否内置任一家供应商数据 */
export function hasVendorData(name: string): boolean {
  const record = vendorProducts(name);
  return VENDOR_NAMES.some((vendor) => record[vendor].length > 0);
}

/** 默认供应商：按 NEB → Thermo → Takara → 愚公 选第一家有的 */
export function defaultVendor(name: string): VendorName {
  const record = vendorProducts(name);
  if (record.NEB.length > 0) {
    return 'NEB';
  }
  if (record.Thermo.length > 0) {
    return 'Thermo';
  }
  if (record.Takara.length > 0) {
    return 'Takara';
  }
  return 'Yugong';
}

/** 某酶全部内置产品页 URL（去重） */
export function vendorUrls(name: string): string[] {
  const record = vendorProducts(name);
  const out: string[] = [];
  for (const vendor of VENDOR_NAMES) {
    for (const product of record[vendor]) {
      if (product.url.length > 0 && !out.includes(product.url)) {
        out.push(product.url);
      }
    }
  }
  return out;
}

/**
 * 内切酶「供应商 / 规格 / 分类」元数据（浮层 worker 独占）。
 *
 * 数据来源纪律：
 * - `enzymeMeta.json` 只放人工录入、且**无法**从酶库推导的可靠数据
 *   （价格、货号、Buffer 活性、甲基化、分类关系、REBASE 编号、供应商网页等）。
 *   NcoI 为逐字准确的验收样本；其余收录酶留空对象，表示「已收录但无可靠商业数据」。
 * - 能从 `enzymes.json` 推导的字段（识别序列、互补序列、切口偏移、突出端、
 *   最适温度、失活温度、来源）在 `getEnzymeMeta` 里实时合并，绝不写死在 json。
 * - 任何缺失或无可靠数据的字段一律用 `DASH`（—）或空数组兜底，禁止编造
 *   价格 / 货号 / Buffer 百分比。
 */
import { complement } from '../core/seq';
import { gpT } from '../i18n/gp';
import type { Enzyme } from '../types';
import { getEnzyme } from './enzymes';
import rawMeta from './enzymeMeta.json';
import { readOverrideMeta } from '../store/enzymeDataUpdateStore';

/** 缺失数据的统一占位符 */
export const DASH = '—';

export interface EnzymeMetaVariant {
  name: string;
  /** chip / 行内显示串；缺省用 name */
  label?: string;
  /** 高保真版本（红色描边选中态） */
  hf: boolean;
}

export interface EnzymeMetaBuffer {
  name: string;
  activity: string;
}

export interface EnzymeMetaMethylation {
  dam: string;
  dcm: string;
  cpg: string;
}

export interface EnzymeMetaCatalog {
  catalog: string;
  size: string;
  price: string;
}

/** json 中的录入结构（全部可选） */
export interface EnzymeMetaInput {
  aliases?: string[];
  supplier?: string;
  variants?: EnzymeMetaVariant[];
  reactionTemp?: string;
  reactionTime?: string;
  inactivation?: string;
  pricePerRxn?: string;
  buffers?: EnzymeMetaBuffer[];
  methylation?: EnzymeMetaMethylation;
  catalog?: EnzymeMetaCatalog[];
  vendorUrl?: string;
  isoschizomer?: string[];
  /** 等裂酶（截图第 2 行） */
  isoschizomerSame?: string[];
  neoschizomer?: string[];
  isocaudomer?: string[];
  rebaseId?: string;
  uri?: string;
}

/** 展示用的完整结构：所有字段都有值，缺失用 DASH / 空数组 */
export interface EnzymeMeta {
  name: string;
  aliases: string[];
  supplier: string;
  variants: EnzymeMetaVariant[];
  reactionTemp: string;
  reactionTime: string;
  inactivation: string;
  pricePerRxn: string;
  buffers: EnzymeMetaBuffer[];
  methylation: EnzymeMetaMethylation | null;
  catalog: EnzymeMetaCatalog[];
  vendorUrl: string;
  isoschizomer: string[];
  isoschizomerSame: string[];
  neoschizomer: string[];
  isocaudomer: string[];
  rebaseId: string;
  uri: string;
  /** 是否在 meta json 中收录 */
  recorded: boolean;
  /** 以下为 enzymes.json 推导字段 */
  site: string;
  siteComplement: string;
  cutTop: number;
  cutBottomAbs: number;
  overhang: number;
  overhangSeq: string;
  optimalTemp: number | null;
  inactiveTemp: number | null;
  source: string;
  isPalindromic: boolean;
  enzyme: Enzyme | null;
}

const RAW = rawMeta as Record<string, EnzymeMetaInput>;

/** 已收录酶名（升序无关，保持录入顺序） */
export const ENZYME_META_NAMES: readonly string[] = Object.freeze(Object.keys(RAW));

/** 收录酶数量 */
export const ENZYME_META_COUNT = ENZYME_META_NAMES.length;

export function isEnzymeRecorded(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(RAW, name);
}

/** meta 条目合法性：普通对象（非数组 / 非 null） */
function isMetaEntry(value: unknown): value is EnzymeMetaInput {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 取某酶的展示元数据。**任何酶名都会返回一个完整结构**：
 * 未收录 / 无商业数据的酶，相关字段为 DASH 或空数组；识别序列等可推导字段照常显示。
 * 远程数据源带 override.meta 且命中该酶名时优先使用（酶库数据更新功能，只做加法）。
 */
export function getEnzymeMeta(name: string): EnzymeMeta {
  const overrideMeta = readOverrideMeta();
  const overrideInput =
    overrideMeta !== null && isMetaEntry(overrideMeta[name]) ? overrideMeta[name] : undefined;
  const input: EnzymeMetaInput = overrideInput ?? RAW[name] ?? {};
  const enzyme = getEnzyme(name) ?? null;
  const site = enzyme?.site ?? DASH;
  const siteComplement = enzyme !== null ? complement(site) : DASH;

  return {
    name,
    aliases: input.aliases ?? [],
    supplier: input.supplier ?? (enzyme !== null ? enzyme.source : DASH),
    variants:
      input.variants ??
      (enzyme !== null ? [{ name: enzyme.name, label: enzyme.name, hf: false }] : []),
    reactionTemp:
      input.reactionTemp ?? (enzyme !== null ? `${enzyme.optimalTemp}°C` : DASH),
    reactionTime: input.reactionTime ?? DASH,
    inactivation:
      input.inactivation ?? (enzyme !== null ? `${enzyme.inactiveTemp}°C` : DASH),
    pricePerRxn: input.pricePerRxn ?? DASH,
    buffers: input.buffers ?? [],
    methylation: input.methylation ?? null,
    catalog: input.catalog ?? [],
    vendorUrl: input.vendorUrl ?? DASH,
    isoschizomer: input.isoschizomer ?? [],
    isoschizomerSame: input.isoschizomerSame ?? [],
    neoschizomer: input.neoschizomer ?? [],
    isocaudomer: input.isocaudomer ?? [],
    rebaseId: input.rebaseId ?? DASH,
    uri: input.uri ?? DASH,
    recorded: isEnzymeRecorded(name),
    site,
    siteComplement,
    cutTop: enzyme?.cutTop ?? 0,
    cutBottomAbs: enzyme?.cutBottomAbs ?? 0,
    overhang: enzyme?.overhang ?? 0,
    overhangSeq: enzyme?.overhangSeq ?? '',
    optimalTemp: enzyme?.optimalTemp ?? null,
    inactiveTemp: enzyme?.inactiveTemp ?? null,
    source: enzyme?.source ?? DASH,
    isPalindromic: enzyme?.isPalindromic ?? false,
    enzyme,
  };
}

/** 突出端类型文案（新文案一律走 gpT，缺 key 用调用方兜底） */
export function overhangLabel(overhang: number): string {
  if (overhang === 0) {
    return gpT('gp.enzyme.blunt', '平末端', 'Blunt end');
  }
  return overhang < 0
    ? gpT('gp.enzyme.overhang5', "5' 突出端", "5' overhang")
    : gpT('gp.enzyme.overhang3', "3' 突出端", "3' overhang");
}

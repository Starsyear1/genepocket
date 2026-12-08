/**
 * 多酶同管酶切兼容性分析。
 *
 * 同管同时酶切必须同时满足：
 * 1. 同一供应商同时提供全部酶；
 * 2. 该供应商存在一个对所有酶活性均为 100% 的 Buffer；
 * 3. 所有酶反应温度一致；
 * 4. 均不受 DNA 甲基化影响（dam / dcm / CpG）。
 *
 * 不满足时只给出简短结论（无共同 Buffer / 温度不一致 / 甲基化阻断），
 * 不再提供分步建议、配方说明或菌株推荐；存在风险时需用户勾选后保存。
 */
import { getEnzyme } from '../data/enzymes';
import {
  bufferKey,
  bufferProfile,
  bufferSaltRank,
  type BufferSalt,
} from './enzymeBuffers';
import {
  VENDOR_NAMES,
  vendorProducts,
  type VendorBuffer,
  type VendorName,
  type VendorProduct,
} from '../data/enzymeVendors';

export type CompatTone = 'ok' | 'info' | 'warn';

export interface CompatMessage {
  tone: CompatTone;
  zh: string;
  en: string;
}

export interface EnzymeVendorView {
  vendor: VendorName;
  /** 该供应商下的产品形态数（常规 / HF / FastDigest …） */
  productTypes: number;
  /** 代表性产品形态的 Buffer 活性（同名取最高） */
  buffers: VendorBuffer[];
  temperatureC: number | null;
  methylation: string;
  methylationRisk: boolean;
}

export interface EnzymeCompatView {
  name: string;
  vendors: EnzymeVendorView[];
  availableVendors: VendorName[];
}

/** 可以同管同时酶切的一组条件 */
export interface FullMatch {
  vendor: VendorName;
  buffer: string;
  temperatureC: number | null;
}

export interface DigestCompatResult {
  enzymes: EnzymeCompatView[];
  /** 同管方案（可能来自多个供应商，各自成立） */
  fullMatches: FullMatch[];
  /** 具有同管方案的供应商（>1 时可写「通用，可任选」） */
  fullVendors: VendorName[];
  messages: CompatMessage[];
  /** 是否存在数据缺失 / 不满足条件，需要用户确认 */
  needsConfirm: boolean;
}

interface ProductState {
  productType: string;
  buffers: { key: string; name: string; activity: string; full: boolean }[];
  temperatureC: number | null;
  methylation: string;
  methylationRisk: boolean;
}

interface EnzymeState {
  name: string;
  products: Partial<Record<VendorName, ProductState[]>>;
  fallbackTempC: number | null;
}

/** Buffer 活性是否为满活性（只认 100%，50-100% 不算） */
function isFullActivity(text: string): boolean {
  return /^\s*100(?:\.0+)?\s*%?\s*$/.test(text.trim());
}

/** 从 "37°C" / "37℃" / "37° C" 里取温度 */
export function parseTemperature(text: string): number | null {
  const match = /(-?\d+(?:\.\d+)?)\s*(?:°|℃|C\b)/i.exec(text);
  if (match !== null) {
    const value = Number(match[1]);
    return Number.isFinite(value) && value > 0 && value <= 100 ? value : null;
  }
  const bare = Number(text.trim());
  return Number.isFinite(bare) && bare > 0 && bare <= 100 ? bare : null;
}

/**
 * 甲基化影响判断。
 * DpnI 依赖 dam 甲基化才能切割，厂家文本里的「敏感」不代表风险，单独放行。
 * 「Blocked by Some Combinations of Overlapping」这类重叠甲基化只在少数组合下发生，
 * 标为轻微影响，不作为同管阻塞条件。
 */
export function methylationRisk(name: string, text: string): boolean {
  if (name.trim().toUpperCase() === 'DPNI') {
    return false;
  }
  const mild = /some combinations|overlap|overlapped|overlapping|某些组合|部分组合|重叠/i;
  const segments = text
    .split(/[；;]/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (/not\s+sensitive|no\s+effect|insensitive|不敏感|不受|无影响/i.test(segment)) {
      continue;
    }
    if (mild.test(segment)) {
      continue;
    }
    if (/blocked|impaired|受阻|不能切断|敏感|sensitive/i.test(segment)) {
      return true;
    }
  }
  return false;
}

/**
 * 从厂家甲基化描述中提取真正受阻的 dam / dcm 类型。
 * 「不敏感 / no effect / 不受影响」、重叠甲基化等轻微情况都不算；CpG、EcoKI 等不返回。
 */
export function methylationDamDcm(text: string): Array<'dam' | 'dcm'> {
  const kinds = new Set<'dam' | 'dcm'>();
  const mild = /some combinations|overlap|overlapped|overlapping|某些组合|部分组合|重叠/i;
  const segments = text
    .split(/[；;，,。\n]|\.(?=[A-Za-z])/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (/not\s+sensitive|no\s+effect|insensitive|不敏感|不受|无影响/i.test(segment)) {
      continue;
    }
    if (mild.test(segment)) {
      continue;
    }
    if (!/blocked|impaired|受阻|不能切断|敏感|sensitive|受影响/i.test(segment)) {
      continue;
    }
    if (/\bdam\b/i.test(segment)) {
      kinds.add('dam');
    }
    if (/\bdcm\b/i.test(segment)) {
      kinds.add('dcm');
    }
  }
  return [...kinds];
}

/** 同一产品形态下的多个规格合并：Buffer 名 → 最高活性，温度与甲基化取首个非空 */
function toProductState(product: VendorProduct, fallbackTempC: number | null): ProductState {
  const map = new Map<string, { key: string; name: string; activities: string[] }>();
  for (const buffer of product.buffers) {
    const key = bufferKey(buffer.name);
    if (key.length === 0) {
      continue;
    }
    const existing = map.get(key);
    if (existing === undefined) {
      map.set(key, { key, name: buffer.name, activities: [buffer.activity] });
    } else {
      existing.activities.push(buffer.activity);
    }
  }
  const buffers = [...map.values()].map((item) => {
    // 取该形态下最好的活性展示；满活性判定要求全部规格都为 100%
    const full = item.activities.every((activity) => isFullActivity(activity));
    const activity = item.activities.find((value) => isFullActivity(value)) ?? item.activities[0] ?? '';
    return { key: item.key, name: item.name, activity, full };
  });
  const tempText = product.reactionTemperature.trim();
  return {
    productType: product.productType.trim() === '' ? product.formName : product.productType,
    buffers,
    temperatureC: parseTemperature(tempText) ?? fallbackTempC,
    methylation: product.methylation,
    methylationRisk: methylationRisk(product.formName, product.methylation),
  };
}

function buildEnzymeState(name: string): EnzymeState {
  const enzyme = getEnzyme(name);
  const record = vendorProducts(name);
  const products: Partial<Record<VendorName, ProductState[]>> = {};
  for (const vendor of VENDOR_NAMES) {
    const list = record[vendor];
    if (list.length === 0) {
      continue;
    }
    const grouped = new Map<string, VendorProduct[]>();
    for (const product of list) {
      const key = `${product.formName}|${product.productType}`;
      const bucket = grouped.get(key);
      if (bucket === undefined) {
        grouped.set(key, [product]);
      } else {
        bucket.push(product);
      }
    }
    products[vendor] = [...grouped.values()].map((group) =>
      toProductState(group[0], enzyme?.optimalTemp ?? null),
    );
  }
  return { name, products, fallbackTempC: enzyme?.optimalTemp ?? null };
}

/** 某供应商某 Buffer 在全部酶下的候选产品 */
function candidatesFor(
  state: EnzymeState,
  vendor: VendorName,
  key: string,
): ProductState[] {
  const list = state.products[vendor];
  if (list === undefined) {
    return [];
  }
  return list.filter((product) => product.buffers.some((b) => b.key === key && b.full));
}

/** 多个温度集合求交集；全部为空时返回 null（表示未知但一致） */
function commonTemperature(sets: Array<Set<number>>): number | null | 'conflict' {
  const nonEmpty = sets.filter((set) => set.size > 0);
  if (nonEmpty.length === 0) {
    return null;
  }
  let common = new Set(nonEmpty[0]);
  for (const set of nonEmpty.slice(1)) {
    common = new Set([...common].filter((value) => set.has(value)));
  }
  if (common.size === 0) {
    return 'conflict';
  }
  return Math.min(...common);
}

function vendorDisplay(vendor: VendorName, lang: 'zh' | 'en'): string {
  if (vendor === 'Yugong') {
    return lang === 'zh' ? '愚公生物' : 'Yugong';
  }
  return vendor;
}

function joinVendors(vendors: readonly VendorName[], lang: 'zh' | 'en'): string {
  return vendors.map((vendor) => vendorDisplay(vendor, lang)).join(lang === 'zh' ? ' / ' : ' / ');
}

/** 多酶兼容性分析（纯函数，数据来自内置供应商库） */
export function analyzeDigest(enzymeNames: readonly string[]): DigestCompatResult {
  const names = Array.from(new Set(enzymeNames.map((name) => name.trim()).filter((name) => name.length > 0)));
  if (names.length <= 1) {
    return {
      enzymes: names.map((name) => toView(buildEnzymeState(name))),
      fullMatches: [],
      fullVendors: [],
      messages: [],
      needsConfirm: false,
    };
  }

  const states = names.map(buildEnzymeState);
  const messages: CompatMessage[] = [];
  const fullMatches: FullMatch[] = [];

  const views = states.map(toView);

  const multiVendor = views.filter((view) => view.availableVendors.length > 1);
  if (multiVendor.length > 0) {
    const zh = multiVendor
      .map((view) => `${view.name}：${joinVendors(view.availableVendors, 'zh')} 均有（可任选）`)
      .join('；');
    const en = multiVendor
      .map((view) => `${view.name}: available from ${joinVendors(view.availableVendors, 'en')}`)
      .join('; ');
    messages.push({
      tone: 'info',
      zh: `${zh}。`,
      en: `${en}.`,
    });
  }

  const allEnzymesVendors = VENDOR_NAMES.filter((vendor) =>
    states.every((state) => (state.products[vendor]?.length ?? 0) > 0),
  );

  // ---- 单品牌同管方案 ----
  let bufferConflict = false;
  let temperatureConflict = false;
  const saltGroups = new Map<BufferSalt, string[]>();
  const tempGroups = new Map<number, string[]>();

  for (const vendor of allEnzymesVendors) {
    const perEnzymeProducts = states.map((state) => state.products[vendor] ?? []);
    const keyCount = new Map<string, { name: string; count: number }>();
    for (const productList of perEnzymeProducts) {
      const seen = new Set<string>();
      for (const product of productList) {
        for (const buffer of product.buffers) {
          if (!buffer.full || seen.has(buffer.key)) {
            continue;
          }
          seen.add(buffer.key);
          const entry = keyCount.get(buffer.key) ?? { name: buffer.name, count: 0 };
          entry.count += 1;
          keyCount.set(buffer.key, entry);
        }
      }
    }

    const commonKeys = [...keyCount.entries()]
      .filter(([, entry]) => entry.count >= states.length)
      .map(([key]) => key);

    if (commonKeys.length === 0) {
      bufferConflict = true;
      // 各酶各自可用的 Buffer 盐等级，用于分步建议
      for (const state of states) {
        const list = state.products[vendor] ?? [];
        let best: { salt: BufferSalt; label: string } | null = null;
        for (const product of list) {
          for (const buffer of product.buffers) {
            if (!buffer.full) {
              continue;
            }
            const profile = bufferProfile(vendor, buffer.name);
            const salt = profile?.salt ?? 'unknown';
            if (best === null || bufferSaltRank(vendor, buffer.name) < bufferSaltRank(vendor, best.label)) {
              best = { salt, label: buffer.name };
            }
          }
        }
        if (best !== null) {
          const listForSalt = saltGroups.get(best.salt) ?? [];
          if (!listForSalt.includes(state.name)) {
            listForSalt.push(state.name);
          }
          saltGroups.set(best.salt, listForSalt);
        }
      }
      continue;
    }

    for (const key of commonKeys) {
      const candidateLists = states.map((state) => candidatesFor(state, vendor, key));
      if (candidateLists.some((list) => list.length === 0)) {
        continue;
      }
      const hasMethylationRisk = candidateLists.some((list) =>
        list.every((product) => product.methylationRisk),
      );
      if (hasMethylationRisk) {
        continue;
      }
      const temp = commonTemperature(
        candidateLists.map(
          (list) => new Set(list.map((product) => product.temperatureC).filter((value): value is number => value !== null)),
        ),
      );
      if (temp === 'conflict') {
        temperatureConflict = true;
        for (let i = 0; i < states.length; i += 1) {
          const temps = new Set(
            candidateLists[i]
              .map((product) => product.temperatureC)
              .filter((value): value is number => value !== null),
          );
          for (const value of temps) {
            const group = tempGroups.get(value) ?? [];
            if (!group.includes(states[i].name)) {
              group.push(states[i].name);
            }
            tempGroups.set(value, group);
          }
        }
        continue;
      }
      const display = keyCount.get(key)?.name ?? key;
      if (!fullMatches.some((match) => match.vendor === vendor && bufferKey(match.buffer) === key)) {
        fullMatches.push({ vendor, buffer: display, temperatureC: temp });
      }
    }
  }

  // ---- 结论 ----
  if (fullMatches.length > 0) {
    const vendors = Array.from(new Set(fullMatches.map((match) => match.vendor)));
    const options = fullMatches
      .map((match) => `${vendorDisplay(match.vendor, 'zh')} ${match.buffer}${match.temperatureC === null ? '' : ` ${match.temperatureC}°C`}`)
      .join('；');
    const optionsEn = fullMatches
      .map((match) => `${vendorDisplay(match.vendor, 'en')} ${match.buffer}${match.temperatureC === null ? '' : ` ${match.temperatureC}°C`}`)
      .join('; ');
    messages.push({
      tone: 'ok',
      zh:
        vendors.length > 1
          ? `同管方案：${options}。${joinVendors(vendors, 'zh')} 通用（可任选一种）`
          : `同管方案：${options}`,
      en:
        vendors.length > 1
          ? `One-tube options: ${optionsEn}. ${joinVendors(vendors, 'en')} are interchangeable`
          : `One-tube option: ${optionsEn}`,
    });
  }

  // 只要存在任意供应商的同管方案，其他供应商的 Buffer / 温度差异就不再是阻塞问题
  const hasFullMatch = fullMatches.length > 0;

  if (allEnzymesVendors.length === 0) {
    messages.push({
      tone: 'warn',
      zh: '没有单一供应商同时提供全部所选酶，无法同管酶切。',
      en: 'No single vendor offers all selected enzymes; one-tube digestion is not possible.',
    });
  }

  if (bufferConflict && !hasFullMatch) {
    const saltTextZh = ([...saltGroups.entries()] as Array<[BufferSalt, string[]]>)
      .sort((a, b) => saltRankOf(a[0]) - saltRankOf(b[0]))
      .map(([salt, list]) => `${saltZh(salt)}：${list.join('、')}`)
      .join('；');
    const saltTextEn = ([...saltGroups.entries()] as Array<[BufferSalt, string[]]>)
      .sort((a, b) => saltRankOf(a[0]) - saltRankOf(b[0]))
      .map(([salt, list]) => `${saltEn(salt)}: ${list.join(', ')}`)
      .join('; ');
    messages.push({
      tone: 'warn',
      zh: `无共同 100% Buffer${saltTextZh.length > 0 ? `（${saltTextZh}）` : ''}。`,
      en: `No common buffer gives 100% activity for every enzyme${saltTextEn.length > 0 ? ` (${saltTextEn})` : ''}.`,
    });
  }

  if (temperatureConflict && !hasFullMatch) {
    const tempTextZh = [...tempGroups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([temp, list]) => `${temp}°C：${list.join('、')}`)
      .join('；');
    const tempTextEn = [...tempGroups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([temp, list]) => `${temp}°C: ${list.join(', ')}`)
      .join('; ');
    messages.push({
      tone: 'warn',
      zh: `反应温度不一致${tempTextZh.length > 0 ? `（${tempTextZh}）` : ''}。`,
      en: `Reaction temperatures differ${tempTextEn.length > 0 ? ` (${tempTextEn})` : ''}.`,
    });
  }

  // 甲基化：逐酶列出真正受阻的 dam / dcm；CpG、EcoKI 等不提示，没有就不写
  const methylationNotesZh: string[] = [];
  const methylationNotesEn: string[] = [];
  for (const state of states) {
    if (state.name.trim().toUpperCase() === 'DPNI') {
      continue; // DpnI 依赖 dam 甲基化才能切割，不属于阻断
    }
    const kinds = new Set<'dam' | 'dcm'>();
    for (const vendor of VENDOR_NAMES) {
      for (const product of state.products[vendor] ?? []) {
        for (const kind of methylationDamDcm(product.methylation)) {
          kinds.add(kind);
        }
      }
    }
    if (kinds.size > 0) {
      methylationNotesZh.push(`${state.name}：${[...kinds].join(' / ')}`);
      methylationNotesEn.push(`${state.name}: ${[...kinds].join(' / ')}`);
    }
  }
  if (methylationNotesZh.length > 0) {
    messages.push({
      tone: 'warn',
      zh: `甲基化阻断：${methylationNotesZh.join('；')}。`,
      en: `Methylation blocked: ${methylationNotesEn.join('; ')}.`,
    });
  }

  const noData = states.filter((state) => views.find((view) => view.name === state.name)?.availableVendors.length === 0);
  if (noData.length > 0) {
    messages.push({
      tone: 'warn',
      zh: `${noData.map((state) => state.name).join('、')} 无供应商数据。`,
      en: `${noData.map((state) => state.name).join(', ')} have no vendor data.`,
    });
  }

  const fullVendors = Array.from(new Set(fullMatches.map((match) => match.vendor)));
  const needsConfirm = messages.some((message) => message.tone === 'warn');

  return {
    enzymes: views,
    fullMatches,
    fullVendors,
    messages,
    needsConfirm,
  };
}

function saltRankOf(salt: BufferSalt): number {
  switch (salt) {
    case 'low':
      return 0;
    case 'medium':
      return 1;
    case 'high':
      return 2;
    case 'universal':
      return 3;
    default:
      return 4;
  }
}

function saltZh(salt: BufferSalt): string {
  switch (salt) {
    case 'low':
      return '低盐';
    case 'medium':
      return '中盐';
    case 'high':
      return '高盐';
    case 'universal':
      return '通用';
    default:
      return '未知';
  }
}

function saltEn(salt: BufferSalt): string {
  switch (salt) {
    case 'low':
      return 'low salt';
    case 'medium':
      return 'medium salt';
    case 'high':
      return 'high salt';
    case 'universal':
      return 'universal';
    default:
      return 'unknown';
  }
}

function toView(state: EnzymeState): EnzymeCompatView {
  const vendors: EnzymeVendorView[] = [];
  for (const vendor of VENDOR_NAMES) {
    const products = state.products[vendor];
    if (products === undefined || products.length === 0) {
      continue;
    }
    const buffers = new Map<string, VendorBuffer>();
    for (const product of products) {
      for (const buffer of product.buffers) {
        const existing = buffers.get(buffer.key);
        if (existing === undefined || (!isFullActivity(existing.activity) && isFullActivity(buffer.activity))) {
          buffers.set(buffer.key, { name: buffer.name, activity: buffer.activity });
        }
      }
    }
    vendors.push({
      vendor,
      productTypes: products.length,
      buffers: [...buffers.values()],
      temperatureC: products.find((product) => product.temperatureC !== null)?.temperatureC ?? null,
      methylation: products.find((product) => product.methylation.trim().length > 0)?.methylation ?? '',
      methylationRisk: products.every((product) => product.methylationRisk),
    });
  }
  return {
    name: state.name,
    vendors,
    availableVendors: vendors.map((vendor) => vendor.vendor),
  };
}

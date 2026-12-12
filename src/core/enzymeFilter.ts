/**
 * 酶切显示过滤纯函数（主理人建好契约；图谱页与序列页共用）。
 *
 * 依据：
 *   - ENZYMES（src/data/enzymes.json）：字段 n=名 s=识别序列(IUPAC) f5=正链切口偏移
 *     f3=负链切口偏移 s5/s3=第二切口(None 为无) o=突出端长度 os=突出端序列
 *     t=最适温度 it=失活温度 c=常用(1/0) src=供应商来源
 *   - enzymeVendors（src/data/enzymeVendors.ts）：各品牌单次反应价（价格筛选数据源）
 *   - useEnzymeDisplayStore（src/store/enzymeDisplayStore.ts）：lib / filter / custom
 */
import {
  cheapestReactionPrice,
  vendorProductsFor,
  type VendorName,
} from '../data/enzymeVendors';
import { BUILTIN_GOLDEN_GATE_NAMES } from '../store/goldenGateStore';
import type { EnzymeFilter, EnzymeLib } from '../store/enzymeDisplayStore';

/** 与 enzymes.json 条目一致的过滤输入 */
export interface EnzymeFilterInput {
  name: string;
  /** IUPAC 识别序列 */
  site: string;
  /** 正链切口偏移（负=向左） */
  f5: number;
  /** 负链切口偏移 */
  f3: number;
  /** 第二切口（null = 无第二切口） */
  s5: number | null;
  s3: number | null;
  /** 突出端长度（0 = 平末端） */
  o: number;
  src: string;
}

/** 酶池 → 允许的 source 集合；null = 不过滤（全部） */
const LIB_SOURCES: Readonly<Record<EnzymeLib, readonly string[] | null>> = {
  nebThermo: ['NEB', 'Thermo'],
  neb: ['NEB'],
  thermo: ['Thermo'],
  takara: ['Takara'],
  yugong: ['Yugong'],
  // 「常用酶」按用户五角星名单判定（ui/map/enzymeDisplay 的 enzymeIsVisible），
  // 这里没有 source 可匹配，返回空集合
  common: [],
  all: null,
};

/** 酶池对应的筛选方案值（设置面板联动用） */
export const LIB_FILTER: Readonly<Record<EnzymeLib, EnzymeFilter>> = {
  nebThermo: 'commercial',
  neb: 'neb',
  thermo: 'thermo',
  takara: 'all',
  yugong: 'yugong',
  common: 'all',
  all: 'all',
};

/** 酶池 source 集合（null = 不过滤） */
export function enzymeLibSources(lib: EnzymeLib): readonly string[] | null {
  return LIB_SOURCES[lib] ?? null;
}

/** 酶池 → 参与价格统计的供应商；null = 全部供应商，[] = 没有供应商（价格筛选全不通过） */
const LIB_VENDORS: Readonly<Record<EnzymeLib, readonly VendorName[] | null>> = {
  nebThermo: ['NEB', 'Thermo'],
  neb: ['NEB'],
  thermo: ['Thermo'],
  takara: ['Takara'],
  yugong: ['Yugong'],
  // 常用酶不限供应商：价格筛选按全部供应商取最低价
  common: null,
  all: null,
};

/**
 * 当前酶池勾选对应的供应商集合。
 * 未勾选任何酶池（空数组）、勾选「全部」或「常用酶」都视为不限制供应商；
 * 只有勾选了具体品牌（NEB / Thermo / Takara / 愚公）才收窄，返回 [] 的情况不存在。
 */
export function vendorsForLibs(libs: readonly EnzymeLib[]): readonly VendorName[] | null {
  if (libs.length === 0 || libs.includes('all')) {
    return null;
  }
  const out = new Set<VendorName>();
  for (const lib of libs) {
    const vendors = LIB_VENDORS[lib];
    // 「常用酶」不限供应商：价格按全部供应商取最低
    if (vendors === null || vendors === undefined) {
      return null;
    }
    for (const vendor of vendors) {
      out.add(vendor);
    }
  }
  return [...out];
}

/** 供应商字段可能为逗号多供应商（如 'NEB,Thermo'）；判断该酶是否属于某供应商 */
export function srcHas(enzymeSrc: string, wanted: string): boolean {
  return enzymeSrc
    .split(',')
    .map((s) => s.trim())
    .includes(wanted);
}

/** 该酶是否属于指定酶池 */
export function enzymeInLib(enzyme: EnzymeFilterInput, lib: EnzymeLib): boolean {
  // 酶库的 src 字段没有 Takara，改用供应商产品数据判定
  if (lib === 'takara') {
    return vendorProductsFor(enzyme.name, 'Takara').length > 0;
  }
  const sources = LIB_SOURCES[lib];
  if (sources === null) {
    return true;
  }
  return sources.some((wanted) => srcHas(enzyme.src, wanted));
}

/** 该酶是否属于任意一个已勾选酶池（空数组 = 全不选） */
export function enzymeInLibs(
  enzyme: EnzymeFilterInput,
  libs: readonly EnzymeLib[],
): boolean {
  return libs.some((lib) => enzymeInLib(enzyme, lib));
}

/** 是否 IIS 型：切口在识别序列之外（如 Esp3I 正链偏移 ≥ 识别序列长度或为负的远端偏移） */
function isIis(enzyme: EnzymeFilterInput): boolean {
  const len = enzyme.site.length;
  const outside = (offset: number): boolean => offset > len || offset <= -len;
  return outside(enzyme.f5) || outside(enzyme.f3) || enzyme.s5 !== null || enzyme.s3 !== null;
}

/**
 * 是否 IIS 型酶（type IIS：切口落在识别序列之外）。
 * 与内部 isIis 的差别：f3 按「相对识别序列末端」解释（enzymes.json 的语义，
 * 正数即序列下游），因此 BsaI / BsmBI 这类 f3 = +4~+5 的酶也能正确判定。
 * 酶库管理里「是否为 IIS 酶」的口径统一走这里。
 */
export function isTypeIis(enzyme: EnzymeFilterInput): boolean {
  const len = enzyme.site.length;
  const outside = (offset: number): boolean => offset < 0 || offset > len;
  return outside(enzyme.f5) || outside(len + enzyme.f3) || enzyme.s5 !== null || enzyme.s3 !== null;
}

/** 单次反应价格上限（元），用户可在酶切显示设置中修改 */
export const DEFAULT_PRICE_MAX = 20;

/**
 * 单条酶是否通过筛选方案；siteCount 为该酶在当前文档中的精确位点数，
 * priceMax 为「价格」方案的可编辑上限（默认 20 元）；
 * vendors 为参与价格统计的供应商（null = 全部）；
 * goldenGateNames 为当前生效的 Golden Gate 酶名（大写，缺省 = 内置 9 个）。
 */
export function enzymePassesFilter(
  enzyme: EnzymeFilterInput,
  filter: EnzymeFilter,
  siteCount: number,
  priceMax: number = DEFAULT_PRICE_MAX,
  vendors: readonly VendorName[] | null = null,
  goldenGateNames: readonly string[] = BUILTIN_GOLDEN_GATE_NAMES,
): boolean {
  switch (filter) {
    case 'single':
      return siteCount === 1;
    case 'double':
      return siteCount === 2;
    case 'both':
      return siteCount === 1 || siteCount === 2;
    case 'iis':
      return isIis(enzyme);
    case 'goldenGate':
      // 只看用户标记（标记只对 IIS 酶开放），不隐含 IIS 判定
      return goldenGateNames.includes(enzyme.name.trim().toUpperCase());
    case 'blunt':
      return enzyme.o === 0;
    case 'sticky':
      return enzyme.o !== 0;
    case 'commercial':
      return (
        srcHas(enzyme.src, 'NEB') ||
        srcHas(enzyme.src, 'Thermo') ||
        srcHas(enzyme.src, 'Yugong')
      );
    case 'neb':
      return srcHas(enzyme.src, 'NEB');
    case 'thermo':
      return srcHas(enzyme.src, 'Thermo');
    case 'yugong':
      return srcHas(enzyme.src, 'Yugong');
    case 'all':
      return true;
    case 'price20': {
      // 价格上限必须基于真实价格：没有价格数据视为不满足，否则筛选形同虚设
      const price = cheapestReactionPrice(enzyme.name, vendors);
      return price !== null && price <= priceMax;
    }
    default:
      return true;
  }
}

/**
 * 是否通过已勾选筛选方案（空数组 = 全不选）。
 *
 * 单/双切点、IIS、Golden Gate、供应商等「类别」之间是多选任一（OR）；
 * 价格是附加约束：勾选后与其余类别同时生效（AND），避免多个筛选叠加后候选反而变多。
 */
export function enzymePassesFilters(
  enzyme: EnzymeFilterInput,
  filters: readonly EnzymeFilter[],
  siteCount: number,
  priceMax: number = DEFAULT_PRICE_MAX,
  vendors: readonly VendorName[] | null = null,
  goldenGateNames: readonly string[] = BUILTIN_GOLDEN_GATE_NAMES,
): boolean {
  if (filters.length === 0) {
    return false;
  }
  const priceOn = filters.includes('price20');
  const structural = filters.filter((filter) => filter !== 'price20');
  const structuralOk =
    structural.length === 0 ||
    structural.some((filter) =>
      enzymePassesFilter(enzyme, filter, siteCount, priceMax, vendors, goldenGateNames),
    );
  const priceOk =
    !priceOn || enzymePassesFilter(enzyme, 'price20', siteCount, priceMax, vendors, goldenGateNames);
  return structuralOk && priceOk;
}

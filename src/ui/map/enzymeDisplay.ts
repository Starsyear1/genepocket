/**
 * 酶切显示共享选项与适配（图谱页 / 底部控制面板 / 酶切显示设置浮层共用）。
 *
 * 语义契约见 src/store/enzymeDisplayStore.ts（lib / filter / custom / showOn*）
 * 与 src/core/enzymeFilter.ts（enzymeInLib / enzymePassesFilter）；
 * 本模块只做「Enzyme → 过滤输入」「酶池/筛选方案 → UI 选项」的适配，
 * 不持有任何业务状态。所有数量都在调用时按 ENZYMES 现算，
 * 保证另一位 worker 扩充 Thermo/愚公源数据后计数自动更新。
 */
import {
  DEFAULT_PRICE_MAX,
  enzymeInLib,
  enzymePassesFilters,
  vendorsForLibs,
  type EnzymeFilterInput,
} from '../../core/enzymeFilter';
import { ENZYMES } from '../../data/enzymes';
import { cheapestReactionPrice } from '../../data/enzymeVendors';
import { gpT } from '../../i18n/gp';
import { BUILTIN_COMMON_NAMES } from '../../store/enzymeCommonStore';
import type { EnzymeFilter, EnzymeLib } from '../../store/enzymeDisplayStore';
import { goldenGateEnzymeNames, useEnzymeGoldenGateStore } from '../../store/goldenGateStore';
import type { Enzyme, EnzymeSite } from '../../types';

/** 图谱 / 线性图上的单个酶切位点 */
export interface MapEnzymeSite {
  name: string;
  /** 位点起点（0-based） */
  base: number;
  /** 该酶在当前文档的精确切点总数（≥2 时环外标签用红色；缺省按 1 处理） */
  count?: number;
}

/** Enzyme（enzymes.json 派生结构）→ enzymeFilter 的过滤输入 */
export function enzymeToFilterInput(enzyme: Enzyme): EnzymeFilterInput {
  return {
    name: enzyme.name,
    site: enzyme.site,
    f5: enzyme.cutTop,
    f3: enzyme.cutBottom,
    // Enzyme 派生结构不携带第二切口，IIS 判定退化为 f5/f3 判定
    s5: null,
    s3: null,
    o: enzyme.overhang,
    src: enzyme.source,
  };
}

/**
 * 酶池真实数量（按 ENZYMES[].source 统计；逗号多供应商各自计入每一家）。
 * 「常用酶」按五角星名单统计；不传 commonNames 时用内置常用酶。
 */
export function libEnzymeCount(
  lib: EnzymeLib,
  commonNames: readonly string[] = BUILTIN_COMMON_NAMES,
): number {
  if (lib === 'common') {
    const wanted = new Set(commonNames.map((name) => name.toUpperCase()));
    let count = 0;
    for (const enzyme of ENZYMES) {
      if (wanted.has(enzyme.name.toUpperCase())) {
        count += 1;
      }
    }
    return count;
  }
  let count = 0;
  for (const enzyme of ENZYMES) {
    if (enzymeInLib(enzymeToFilterInput(enzyme), lib)) {
      count += 1;
    }
  }
  return count;
}

export interface EnzymeLibOption {
  value: EnzymeLib;
  label: string;
}

/** 酶池 6 选项（多选；「常用酶」「全部」为整池模式，与供应商互斥） */
export function enzymeLibOptions(): readonly EnzymeLibOption[] {
  return [
    { value: 'neb', label: 'NEB' },
    { value: 'thermo', label: 'Thermo' },
    { value: 'takara', label: 'Takara' },
    { value: 'yugong', label: gpT('gp.enzdisp.yugong', '愚公生物', 'Yugong Bio') },
    { value: 'common', label: gpT('gp.enzdisp.libCommon', '常用酶', 'Common') },
    { value: 'all', label: gpT('gp.enzdisp.libAll', '全部', 'All') },
  ];
}

export interface EnzymeFilterOption {
  value: EnzymeFilter;
  /** 完整名（酶切显示设置浮层的单选列表用） */
  label: string;
  /** 短名（图谱页底部下拉收起态用） */
  short: string;
}

/**
 * 筛选方案 8 选项（语义一一对应 enzymePassesFilter 的分支；供应商类方案已下线；
 * 「Golden Gate」按用户标记的酶名集合判定，与「IIS 酶」相互独立）。
 * priceMax 仅影响价格项文案。
 */
export function enzymeFilterOptions(priceMax: number = DEFAULT_PRICE_MAX): readonly EnzymeFilterOption[] {
  return [
    {
      value: 'single',
      label: gpT('gp.enzdisp.single', '单切点酶', 'Single cutters'),
      short: gpT('gp.enzdisp.single.short', '单切点酶', 'Single'),
    },
    {
      value: 'double',
      label: gpT('gp.enzdisp.double', '双切点酶', 'Double cutters'),
      short: gpT('gp.enzdisp.double.short', '双切点酶', 'Double'),
    },
    {
      value: 'iis',
      label: gpT('gp.enzdisp.iis', 'IIS 酶', 'IIS enzymes'),
      short: gpT('gp.enzdisp.iis.short', 'IIS 酶', 'IIS'),
    },
    {
      value: 'goldenGate',
      label: gpT('gp.enzdisp.goldenGate', 'Golden Gate', 'Golden Gate'),
      short: gpT('gp.enzdisp.goldenGate.short', 'Golden Gate', 'Golden Gate'),
    },
    {
      value: 'blunt',
      label: gpT('gp.enzdisp.blunt', '平末端酶', 'Blunt cutters'),
      short: gpT('gp.enzdisp.blunt.short', '平末端', 'Blunt'),
    },
    {
      value: 'sticky',
      label: gpT('gp.enzdisp.sticky', '粘性末端酶', 'Sticky cutters'),
      short: gpT('gp.enzdisp.sticky.short', '粘性末端', 'Sticky'),
    },
    {
      value: 'all',
      label: gpT('gp.enzdisp.all', '所有酶', 'All enzymes'),
      short: gpT('gp.enzdisp.all.short', '全部', 'All'),
    },
    {
      value: 'price20',
      label: gpT(
        'gp.enzdisp.price20',
        `单次反应价 ≤ ¥${priceMax}`,
        `≤ ¥${priceMax} per reaction`,
      ),
      short: `≤¥${priceMax}`,
    },
  ];
}

/** 筛选方案短名（图谱页下拉收起态显示用） */
export function enzymeFilterShortLabel(
  filter: EnzymeFilter,
  priceMax: number = DEFAULT_PRICE_MAX,
): string {
  return enzymeFilterOptions(priceMax).find((option) => option.value === filter)?.short ?? filter;
}

/** 多选下「当前酶池」的摘要文案（底部面板收起态） */
export function libsSummary(libs: readonly EnzymeLib[]): string {
  if (libs.length === 0) {
    return gpT('gp.enzdisp.noneSelected', '未选酶池', 'No pool');
  }
  const labels = enzymeLibOptions()
    .filter((option) => libs.includes(option.value))
    .map((option) => option.label);
  if (labels.length <= 1) {
    return labels[0] ?? '';
  }
  return `${labels[0]} +${labels.length - 1}`;
}

/** 多选下「筛选方案」的摘要文案（底部面板收起态） */
export function filtersSummary(
  filters: readonly EnzymeFilter[],
  priceMax: number = DEFAULT_PRICE_MAX,
): string {
  if (filters.length === 0) {
    return gpT('gp.enzdisp.noneSelected', '未选方案', 'No scheme');
  }
  const labels = enzymeFilterOptions(priceMax)
    .filter((option) => filters.includes(option.value))
    .map((option) => option.short);
  if (labels.length <= 1) {
    return labels[0] ?? '';
  }
  return `${labels[0]} +${labels.length - 1}`;
}

/** 酶显示判定所需的偏好（store 子集） */
export interface EnzymeVisibilityPrefs {
  libs: readonly EnzymeLib[];
  filters: readonly EnzymeFilter[];
  manualMode: boolean;
  manualSelected: readonly string[];
  custom: readonly string[];
  /** 已归档（隐藏）的酶名（大写）；缺省视为没有归档 */
  archived?: readonly string[];
  /** 单次反应价格上限（元）；缺省 20 */
  priceMax?: number;
  /** 「常用酶」酶池使用的五角星名单（大写）；缺省用内置常用酶 */
  commonNames?: readonly string[];
  /** 「Golden Gate」方案使用的酶名名单（大写）；缺省读取 goldenGateStore（内置 9 个） */
  goldenGateNames?: readonly string[];
}

/**
 * 单个酶是否显示（图谱与序列共用的唯一口径）：
 *   归档（隐藏）→ 任何模式下都不显示；
 *   手动模式 → 只看 manualSelected；
 *   自动模式 → custom 始终显示，其余 = 酶池（任一）∩ 筛选方案（任一）。
 * 酶池「常用酶」按驱动 UI 的五角星名单判定，其余按供应商。
 */
export function enzymeIsVisible(
  name: string,
  enzyme: Enzyme | undefined,
  siteCount: number,
  prefs: EnzymeVisibilityPrefs,
): boolean {
  const key = name.toUpperCase();
  if (prefs.archived !== undefined && prefs.archived.includes(key)) {
    return false;
  }
  if (prefs.manualMode) {
    return prefs.manualSelected.includes(key);
  }
  if (prefs.custom.includes(key)) {
    return true;
  }
  if (enzyme === undefined) {
    return false;
  }
  const input = enzymeToFilterInput(enzyme);
  const commonNames = prefs.commonNames ?? BUILTIN_COMMON_NAMES;
  const commonSet = new Set(commonNames.map((item) => item.toUpperCase()));
  // Golden Gate 名单不随组件重渲染订阅，调用时按 store 现值取（设置里改完即生效）
  const goldenGateNames =
    prefs.goldenGateNames ?? goldenGateEnzymeNames(useEnzymeGoldenGateStore.getState().custom);
  return (
    prefs.libs.some((lib) => (lib === 'common' ? commonSet.has(key) : enzymeInLib(input, lib))) &&
    enzymePassesFilters(
      input,
      prefs.filters,
      siteCount,
      prefs.priceMax,
      vendorsForLibs(prefs.libs),
      goldenGateNames,
    )
  );
}

/** 序列区 / 导出共用的酶切标记 */
export interface EnzymeMark {
  name: string;
  /** 标注列（识别序列起点，0-based） */
  base: number;
  siteStart: number;
  siteEnd: number;
  strand: 1 | -1;
  /** 酶切反应表跳转后强制显示：酶名加粗 */
  emphasis?: boolean;
}

export interface CollectEnzymeMarksOptions {
  sitesByEnzyme: Record<string, EnzymeSite[]>;
  siteTotals: Record<string, number>;
  prefs: EnzymeVisibilityPrefs;
  /** 序列区「显示酶切位点」开关；关闭时只有 emphasis 里的酶强制显示 */
  showOnSeq: boolean;
  /** 酶切反应表跳转强制显示的酶名（大写） */
  emphasis?: ReadonlySet<string>;
  /** 取样窗口（闭区间，0-based）；缺省整条序列 */
  window?: { start: number; end: number };
  /** 自动模式下非手动/自定义酶最多显示多少个（默认 24，与序列区一致） */
  maxEnzymes?: number;
}

/**
 * 酶切标记收集（序列区与导出的唯一口径）：
 *   总开关 → 归档/手动模式/酶池 ∩ 筛选方案 → 手动或自定义必显
 *   → 自动模式按单次反应价格取前 N 个 → 过滤识别序列 <4bp → 按位点排序。
 * 视图传入当前可见窗口（只标注窗口内有位点的酶），导出传整条序列。
 */
export function collectEnzymeMarks(options: CollectEnzymeMarksOptions): EnzymeMark[] {
  const { sitesByEnzyme, siteTotals, prefs, showOnSeq } = options;
  const emphasis = options.emphasis ?? new Set<string>();
  if (!showOnSeq && emphasis.size === 0) {
    return [];
  }
  const maxEnzymes = options.maxEnzymes ?? 24;
  const winStart = options.window?.start ?? 0;
  const winEnd = options.window?.end ?? Number.POSITIVE_INFINITY;

  const alwaysNames: string[] = [];
  const restNames: string[] = [];
  const processed = new Set<string>();
  for (const enzyme of ENZYMES) {
    const sites = sitesByEnzyme[enzyme.name];
    if (sites === undefined || sites.length === 0) {
      continue;
    }
    const key = enzyme.name.toUpperCase();
    processed.add(key);
    const preciseCount = siteTotals[enzyme.name] ?? sites.length;
    const forced = emphasis.has(key);
    if (!forced && !enzymeIsVisible(enzyme.name, enzyme, preciseCount, prefs)) {
      continue;
    }
    if (
      forced ||
      prefs.manualMode ||
      prefs.custom.includes(key) ||
      prefs.manualSelected.includes(key)
    ) {
      alwaysNames.push(enzyme.name);
    } else {
      restNames.push(enzyme.name);
    }
  }
  // custom 酶可能不在 ENZYMES 全库（自定义），单独补入
  for (const name of prefs.manualMode ? prefs.manualSelected : prefs.custom) {
    const key = name.toUpperCase();
    if (processed.has(key)) {
      continue;
    }
    if (sitesByEnzyme[name] !== undefined) {
      alwaysNames.push(name);
    }
  }
  // 其余酶：只保留取样窗口内有位点的，按单次反应价格升序（便宜优先），
  // 同价位再按最左位点排序，最多 maxEnzymes 个
  const limited = restNames
    .map((name) => {
      const sites = sitesByEnzyme[name] ?? [];
      let at = -1;
      for (const site of sites) {
        if (site.siteEnd >= winStart && site.siteStart <= winEnd) {
          if (at < 0 || site.siteStart < at) {
            at = site.siteStart;
          }
        }
      }
      return { name, at, price: cheapestReactionPrice(name) };
    })
    .filter((entry) => entry.at >= 0)
    .sort((a, b) => {
      const pa = a.price ?? Number.POSITIVE_INFINITY;
      const pb = b.price ?? Number.POSITIVE_INFINITY;
      return pa - pb || a.at - b.at || a.name.localeCompare(b.name);
    })
    .slice(0, maxEnzymes)
    .map((entry) => entry.name);

  const out: EnzymeMark[] = [];
  for (const name of [...alwaysNames, ...limited]) {
    const sites = sitesByEnzyme[name];
    if (sites === undefined) {
      continue;
    }
    for (const site of sites) {
      // 识别序列 < 4bp 的酶（AbaSI='C' 这类）没有信息量，避免刷屏
      if (site.siteEnd - site.siteStart < 4) {
        continue;
      }
      out.push({
        name,
        base: site.siteStart,
        siteStart: site.siteStart,
        siteEnd: site.siteEnd,
        strand: site.strand === -1 ? -1 : 1,
        ...(emphasis.has(name.toUpperCase()) ? { emphasis: true } : {}),
      });
    }
  }
  out.sort((a, b) => a.base - b.base);
  return out;
}

/**
 * 酶库加载与索引（`src/data/enzymes.json` 是 NEB/REBASE/Thermo/Takara/愚公生物整理出的 428 条记录）。
 *
 * JSON 字段：n 名称 / s 识别序列 / f5 正链切口 / f3 负链切口 / s5 s3 备用切口 /
 *            o 突出端 / os 突出端序列 / t 最适温度 / it 失活温度 / c 常用 / src 来源。
 *
 * 派生字段在这里一次算好并冻结，全库复用（避免每次扫描重算）。
 */
import type { Enzyme } from '../types';
import { reverseComplementSite } from '../core/enzymes';
import rawEnzymes from './enzymes.json';
import {
  BUILTIN_ENZYME_DATA_VERSION,
  loadValidatedOverride,
} from '../store/enzymeDataUpdateStore';

/** 内置酶库数据版本（远程数据源更新后由 enzymeDataUpdateStore 的 remoteVersion 覆盖显示） */
export const ENZYME_DATA_VERSION: string = BUILTIN_ENZYME_DATA_VERSION;

interface RawEnzyme {
  n: string;
  s: string;
  f5: number;
  f3: number;
  s5: number | null;
  s3: number | null;
  o: number;
  os: string;
  t: number;
  it: number;
  c: 0 | 1;
  src: string;
}

const BUILTIN_RAW = rawEnzymes as unknown as RawEnzyme[];

/**
 * 启动时读取持久化的远程覆盖数据（设置页「酶库数据」更新成功后保存）。
 * 未配置 / 校验不过 → 回退内置 RAW。
 */
const OVERRIDE_RAW = loadValidatedOverride();

const RAW: readonly RawEnzyme[] = OVERRIDE_RAW ?? BUILTIN_RAW;

/** JSON → Enzyme（补齐 cutBottomAbs / isPalindromic / isExotic） */
function toEnzyme(raw: RawEnzyme): Enzyme {
  const site = raw.s.toUpperCase();
  // f3 一律相对识别序列末端：负数 = 序列内（EcoRI -1 → 5），
  // 正数 = 下游 N 个碱基（BsaI +5 → 11，GGTCTC(1/5)）。此前正数被当成绝对坐标，
  // 导致 BsaI 等 IIS 酶的下链切口错算为 5。
  const cutBottomAbs = site.length + raw.f3;
  const isPalindromic = site === reverseComplementSite(site);
  const isExotic =
    site.length < 4 ||
    raw.f5 > site.length ||
    cutBottomAbs > site.length ||
    cutBottomAbs < 0;
  return Object.freeze({
    name: raw.n,
    site,
    cutTop: raw.f5,
    cutBottom: raw.f3,
    cutBottomAbs,
    overhang: raw.o,
    overhangSeq: raw.os ?? '',
    optimalTemp: raw.t,
    inactiveTemp: raw.it,
    common: raw.c === 1,
    source: raw.src,
    isPalindromic,
    isExotic,
  });
}

/** 全库（按名称升序，UI 列表直接可用） */
export const ENZYMES: readonly Enzyme[] = Object.freeze(
  RAW.map(toEnzyme).sort((a, b) => a.name.localeCompare(b.name)),
);

/** 名称索引 */
export const ENZYME_BY_NAME: ReadonlyMap<string, Enzyme> = new Map(
  ENZYMES.map((e) => [e.name, e] as const),
);

/** 常用酶（JSON 的 c === 1） */
export const COMMON_ENZYMES: readonly Enzyme[] = Object.freeze(ENZYMES.filter((e) => e.common));

/** 酶库规模，供 UI 显示与单测断言 */
export const ENZYME_COUNT = ENZYMES.length;

/** 按名称取酶；不存在返回 undefined（调用方负责提示） */
export function getEnzyme(name: string): Enzyme | undefined {
  return ENZYME_BY_NAME.get(name);
}

/**
 * 取得当前生效的酶集合。
 * @param set 'common' | 'all'
 * @param myEnzymes 「我的酶」名单（仅补充，不替代集合）
 * @param commonNames 用户自定义的常用酶名（不传 = 内置常用酶）
 */
export function getEnzymeSet(
  set: 'common' | 'all',
  myEnzymes: readonly string[] = [],
  commonNames?: readonly string[],
): readonly Enzyme[] {
  const commonSet = commonNames === undefined ? null : new Set(commonNames.map((n) => n.toUpperCase()));
  const base =
    set === 'common'
      ? commonSet === null
        ? COMMON_ENZYMES
        : ENZYMES.filter((enzyme) => commonSet.has(enzyme.name.toUpperCase()))
      : ENZYMES;
  if (myEnzymes.length === 0) {
    return base;
  }
  const picked = myEnzymes
    .map((name) => ENZYME_BY_NAME.get(name))
    .filter((e): e is Enzyme => e !== undefined);
  const merged = new Map<string, Enzyme>();
  for (const e of base) {
    merged.set(e.name, e);
  }
  for (const e of picked) {
    merged.set(e.name, e);
  }
  return Object.freeze([...merged.values()].sort((a, b) => a.name.localeCompare(b.name)));
}

/** 名称前缀/子串搜索（不区分大小写，前缀优先） */
export function searchEnzymes(
  query: string,
  enzymes: readonly Enzyme[] = ENZYMES,
): readonly Enzyme[] {
  const q = query.trim().toLowerCase();
  if (q.length === 0) {
    return enzymes;
  }
  const prefix: Enzyme[] = [];
  const contains: Enzyme[] = [];
  for (const e of enzymes) {
    const name = e.name.toLowerCase();
    if (name.startsWith(q)) {
      prefix.push(e);
    } else if (name.includes(q)) {
      contains.push(e);
    }
  }
  return Object.freeze([...prefix, ...contains]);
}

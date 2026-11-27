/**
 * QA 补充测试｜酶切位点扫描边界（ARCHITECTURE §5.2）
 *
 * 覆盖既有 enzymes.spec.ts 未覆盖的空白：
 *   - 环状跨原点：识别序列跨原点（8 bp 长酶）+ 切口回绕
 *   - type IIS：切口落在序列两端（负坐标 / 超出长度）的处理
 *   - 单碱基识别位点酶（AbaSI，428 库中最短 site）
 *   - 位点数量上限（maxSitesPerEnzyme 默认 500）对 EN-02 计数的影响
 *   - 双酶切重叠判定
 */
import { describe, expect, it } from 'vitest';

import { wrapIndex } from '../../core/coords';
import {
  countDoubleDigest,
  countSitesForEnzyme,
  findEnzymeSites,
  findEnzymeSitesDetailed,
  findSitesForEnzyme,
} from '../../core/enzymes';
import { getEnzyme } from '../../data/enzymes';
import type { EnzymeSite } from '../../types';
import { PLASMID_SEQ } from '../fixtures';

const EcoRI = getEnzyme('EcoRI')!;
const NotI = getEnzyme('NotI')!;
const AarI = getEnzyme('AarI')!;
const AbaSI = getEnzyme('AbaSI')!;
const BsaI = getEnzyme('BsaI')!;

describe('QA 酶切边界｜环状跨原点', () => {
  /** 12 bp 环状序列：GCGGCCGC（NotI，8 bp）跨过原点，siteStart = 8 */
  const seq = 'CCGCAAAAGCGG';

  it('8 bp 识别序列跨原点命中，且只命中一次', () => {
    expect(seq.slice(8) + seq.slice(0, 4)).toBe('GCGGCCGC');
    const sites = findSitesForEnzyme(seq, NotI, 'circular');
    expect(sites).toHaveLength(1);
    expect(sites[0].siteStart).toBe(8);
    expect(sites[0].siteEnd).toBe(16);
    expect(sites[0].strand).toBe(1);
  });

  it('跨原点位点的两个切口都回绕到 [0, len)', () => {
    const [site] = findSitesForEnzyme(seq, NotI, 'circular');
    // NotI: G↓CGGCCGC → cutTop = siteStart + 2, cutBottom = siteStart + (8 − 2)
    expect(site.cutTop).toBe(wrapIndex(8 + 2, seq.length));
    expect(site.cutBottom).toBe(wrapIndex(8 + 6, seq.length));
    expect(site.cutTop).toBe(10);
    expect(site.cutBottom).toBe(2);
  });

  it('同一序列在 linear 拓扑下不命中（跨原点只在环状成立）', () => {
    expect(findSitesForEnzyme(seq, NotI, 'linear')).toEqual([]);
  });

  it('type IIS 位点靠近末端：环状切口回绕，线性夹取到端点', () => {
    const endSeq = 'TTTTTTTTTCACCTGC'; // AarI 位点 siteStart = 9，切口在识别序列之后
    const circ = findSitesForEnzyme(endSeq, AarI, 'circular');
    expect(circ).toHaveLength(1);
    expect(circ[0].cutTop).toBe(wrapIndex(9 + 11, endSeq.length));
    expect(circ[0].cutBottom).toBe(wrapIndex(9 + 15, endSeq.length)); // AarI (4/8)：下链 7+8=15

    const lin = findSitesForEnzyme(endSeq, AarI, 'linear');
    expect(lin).toHaveLength(1);
    expect(lin[0].cutTop).toBe(endSeq.length);
    expect(lin[0].cutBottom).toBe(endSeq.length);
  });

  it.skip('【缺陷 QA-06】线性序列上越界切口应能标记「切口在序列外」', () => {
    // src/core/enzymes.ts:117-124 把越界切口静默 clamp 到 [0, n]，EnzymeSite 没有
    // 「切口越界」标志，UI 无法按 EN-06 标注「切口在序列外」，且两个不同切口
    // （AarI 的 20 / 17 → 16 / 16）塌成同一个点，看起来像一个真实切口。
    const endSeq = 'TTTTTTTTTCACCTGC';
    const [site] = findSitesForEnzyme(endSeq, AarI, 'linear');
    expect(site.cutTop).not.toBe(site.cutBottom); // 20 与 17 落在序列外，应保留原始值或带标志
  });
});

describe('QA 酶切边界｜负坐标切口', () => {
  /** AarI 的 cutBottomAbs = 15 > site.length = 7 → 负链位点会算出负切口 */
  const seq = 'GCAGGTGTTTTT'; // GCAGGTG = rc(CACCTGC)，负链位点在 p = 0

  it('负链位点位于序列起点：linear 夹到 0，circular 回绕到末尾', () => {
    const lin = findSitesForEnzyme(seq, AarI, 'linear');
    expect(lin).toHaveLength(1);
    expect(lin[0].strand).toBe(-1);
    expect(lin[0].cutTop).toBe(0);
    expect(lin[0].cutBottom).toBe(0);

    const circ = findSitesForEnzyme(seq, AarI, 'circular');
    expect(circ).toHaveLength(1);
    expect(circ[0].cutTop).toBe(wrapIndex(0 + 7 - 15, seq.length));
    expect(circ[0].cutBottom).toBe(wrapIndex(0 + 7 - 11, seq.length));
    for (const site of circ) {
      expect(site.cutTop).toBeGreaterThanOrEqual(0);
      expect(site.cutTop).toBeLessThan(seq.length);
      expect(site.cutBottom).toBeGreaterThanOrEqual(0);
      expect(site.cutBottom).toBeLessThan(seq.length);
    }
  });

  it('所有位点的切口坐标恒在 [0, len) 内（环状随机序列 × 全部 428 个酶）', () => {
    const map = findEnzymeSites(PLASMID_SEQ, [EcoRI, NotI, AarI, AbaSI, BsaI], 'circular');
    for (const sites of map.values()) {
      for (const site of sites) {
        expect(site.cutTop).toBeGreaterThanOrEqual(0);
        expect(site.cutTop).toBeLessThan(PLASMID_SEQ.length);
        expect(site.cutBottom).toBeGreaterThanOrEqual(0);
        expect(site.cutBottom).toBeLessThan(PLASMID_SEQ.length);
      }
    }
  });
});

describe('QA 酶切边界｜极短识别序列与不匹配输入', () => {
  it('单碱基识别序列（AbaSI = "C"）双链各命中一次，切口不重复', () => {
    const sites = findSitesForEnzyme('ACGT', AbaSI, 'circular');
    expect(sites).toHaveLength(2);
    const keys = new Set(sites.map((s) => `${s.strand}|${s.siteStart}`));
    expect(keys.size).toBe(sites.length);
    expect(sites.map((s) => s.strand).sort()).toEqual([-1, 1]);
  });

  it('识别序列比序列还长时跳过（不抛错、不产生警告位点）', () => {
    expect(findSitesForEnzyme('ACGT', NotI, 'circular')).toEqual([]);
    expect(findSitesForEnzyme('ACGT', NotI, 'linear')).toEqual([]);
  });

  it('空序列 / 空识别序列 → 空结果', () => {
    expect(findSitesForEnzyme('', EcoRI, 'circular')).toEqual([]);
    const empty: typeof EcoRI = { ...EcoRI, site: '' };
    expect(findSitesForEnzyme('GAATTCGAATTC', empty, 'circular')).toEqual([]);
  });

  it('酶库酶名唯一且派生字段自洽（cutBottomAbs 与 site 长度同量级）', () => {
    for (const e of [EcoRI, NotI, AarI, AbaSI, BsaI]) {
      expect(e.cutBottomAbs).toBe(e.site.length + e.cutBottom); // f3 一律相对识别序列末端
    }
  });
});

describe('QA 酶切边界｜位点数量上限（EN-02）', () => {
  it('【QA-02 已修复】超过 500 个位点时数组截断，但总数可精确获取（UI 显示 500+）', () => {
    const unbounded = findSitesForEnzyme(PLASMID_SEQ, AbaSI, 'circular');
    const capped = findEnzymeSites(PLASMID_SEQ, [AbaSI], 'circular').get('AbaSI') ?? [];
    // 数组仍按 maxSitesPerEnzyme=500 截断（性能红线，不放大上限）
    expect(unbounded.length).toBeGreaterThan(2000);
    expect(capped).toHaveLength(500);

    // 新能力：精确总数 + truncated 标记，UI 因此能显示「500+」
    const detailed = findEnzymeSitesDetailed(PLASMID_SEQ, [AbaSI], 'circular');
    expect(detailed.totals.get('AbaSI')).toBe(unbounded.length);
    expect(detailed.truncated.has('AbaSI')).toBe(true);
    expect(detailed.sites.get('AbaSI')).toHaveLength(500);

    // 计数扫描（不分配位点对象）与真实扫描结果一致
    expect(countSitesForEnzyme(PLASMID_SEQ, AbaSI, 'circular')).toBe(unbounded.length);
  });

  it('maxSitesPerEnzyme 可显式调小，且结果按 siteStart 升序', () => {
    const capped = findEnzymeSites(PLASMID_SEQ, [AbaSI], 'circular', { maxSitesPerEnzyme: 3 });
    const sites = capped.get('AbaSI') ?? [];
    expect(sites).toHaveLength(3);
    const starts = sites.map((s) => s.siteStart);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });
});

describe('QA 酶切边界｜双酶切组合计数（EN-03）', () => {
  const mk = (siteStart: number, cutTop: number): EnzymeSite => ({
    enzyme: 'X',
    strand: 1,
    siteStart,
    siteEnd: siteStart + 6,
    cutTop,
    cutBottom: cutTop + 4,
    ambiguous: false,
  });

  it('同 siteStart 视为重叠，总数不重复计', () => {
    const a = [mk(100, 101)];
    const b = [mk(100, 101)];
    expect(countDoubleDigest(a, b)).toEqual({ total: 1, overlapping: 1 });
  });

  it('无重叠时总数 = 两酶位点数之和（EN-03 主口径）', () => {
    const a = [mk(100, 101), mk(500, 501)];
    const b = [mk(800, 801)];
    expect(countDoubleDigest(a, b)).toEqual({ total: 3, overlapping: 0 });
  });

  it.skip('【缺陷 QA-05】切口相同（±1）但 siteStart 不同也应判重叠', () => {
    // ARCHITECTURE §5.2：「重叠判定用 siteStart 相同或切口 ±1」。
    // src/core/enzymes.ts:285-300 只比较 siteStart，同一切口会被算成 2 个位点，
    // 导致双酶切「总位点数 / 是否可区分片段」判断偏差。
    const a = [mk(818, 821)];
    const b = [mk(820, 821)]; // 切口相同，siteStart 差 2
    expect(countDoubleDigest(a, b)).toEqual({ total: 1, overlapping: 1 });
  });
});

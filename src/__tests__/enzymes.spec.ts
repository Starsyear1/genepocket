import { describe, expect, it } from 'vitest';

import {
  cutOffsetAbs,
  findEnzymeSites,
  findSitesForEnzyme,
  reverseComplementSite,
  siteToMask,
} from '../core/enzymes';
import { ENZYME_COUNT, ENZYMES, getEnzyme, searchEnzymes } from '../data/enzymes';
import {
  buildWrappingBsaIPlasmid,
  LONG_REFERENCE,
  makeRandomSequence,
  PLASMID_LENGTH,
  PLASMID_SEQ,
} from './fixtures';

function enzyme(name: string) {
  const e = getEnzyme(name);
  if (e === undefined) {
    throw new Error(`missing enzyme ${name}`);
  }
  return e;
}

describe('酶库加载', () => {
  it('428 条记录，派生字段已算好', () => {
    expect(ENZYME_COUNT).toBe(428);
    const ecoRI = enzyme('EcoRI');
    expect(ecoRI.site).toBe('GAATTC');
    expect(ecoRI.cutBottomAbs).toBe(5); // f3 = -1 → 6 + (-1)
    expect(ecoRI.isPalindromic).toBe(true);
    expect(ecoRI.isExotic).toBe(false);

    const bsaI = enzyme('BsaI');
    expect(bsaI.cutTop).toBe(7);
    // GGTCTC(1/5)：上链 6+1=7，下链 6+5=11（f3 相对识别序列末端）
    expect(bsaI.cutBottomAbs).toBe(11);
    expect(bsaI.isPalindromic).toBe(false);

    // TspRI：o=10 但 os='NNCASTGNN'（9 字符），突出端只读 o/os，绝不互相推导
    const tspRI = enzyme('TspRI');
    expect(tspRI.overhang).toBe(10);
    expect(tspRI.overhangSeq.length).toBe(9);
  });

  it('cutOffsetAbs 返回酶自身坐标系偏移', () => {
    expect(cutOffsetAbs(enzyme('BsaI'))).toEqual({ top: 7, bottom: 11 });
  });

  it('IUPAC 掩码与反向互补', () => {
    expect(siteToMask('GAATTC')).toEqual([4, 1, 1, 8, 8, 2]);
    expect(reverseComplementSite('GGTCTC')).toBe('GAGACC');
    expect(reverseComplementSite('CASTG')).toBe('CASTG');
  });

  it('名称搜索大小写无关且前缀优先', () => {
    const hits = searchEnzymes('eco').map((e) => e.name);
    expect(hits).toContain('EcoRI');
    expect(hits).toContain('EcoRV');
    expect(hits[0].toLowerCase().startsWith('eco')).toBe(true);
  });

  it('酶名唯一', () => {
    const names = new Set(ENZYMES.map((e) => e.name));
    expect(names.size).toBe(ENZYMES.length);
  });
});

describe('EcoRI 位点（pEGFP-N1 黄金值：切口 821 / 825）', () => {
  const sites = findSitesForEnzyme(PLASMID_SEQ, enzyme('EcoRI'), 'circular');

  it('唯一位点', () => {
    expect(sites).toHaveLength(1);
  });

  it('识别序列与双链切口坐标', () => {
    const site = sites[0];
    expect(site.siteStart).toBe(820);
    expect(site.siteEnd).toBe(826);
    expect(site.cutTop).toBe(821);
    expect(site.cutBottom).toBe(825);
    expect(site.strand).toBe(1);
    expect(site.ambiguous).toBe(false);
  });

  it('线性拓扑下同一位置结果一致', () => {
    const linear = findSitesForEnzyme(PLASMID_SEQ, enzyme('EcoRI'), 'linear');
    expect(linear).toHaveLength(1);
    expect(linear[0].cutTop).toBe(821);
  });
});

describe('BsaI 类型 IIS 切口', () => {
  const sites = findSitesForEnzyme(PLASMID_SEQ, enzyme('BsaI'), 'circular').sort(
    (a, b) => a.siteStart - b.siteStart,
  );

  it('正链与负链各一个位点', () => {
    expect(sites).toHaveLength(2);
    expect(sites[0].strand).toBe(1);
    expect(sites[1].strand).toBe(-1);
  });

  it('正链：GGTCTC @100 → 切口 107 / 111（GGTCTC(1/5)，识别序列之外）', () => {
    expect(sites[0].siteStart).toBe(100);
    expect(sites[0].cutTop).toBe(107);
    expect(sites[0].cutBottom).toBe(111);
  });

  it('负链：GAGACC @200 → 切口 195 / 199（坐标系翻转）', () => {
    expect(sites[1].siteStart).toBe(200);
    expect(sites[1].cutTop).toBe(195);
    expect(sites[1].cutBottom).toBe(199);
  });
});

describe('HindIII 与单位点去重', () => {
  it('AAGCTT @1000（回文酶只扫正链，不重复记负链）', () => {
    const sites = findSitesForEnzyme(PLASMID_SEQ, enzyme('HindIII'), 'circular');
    expect(sites).toHaveLength(1);
    expect(sites[0].siteStart).toBe(1000);
    expect(sites[0].cutTop).toBe(1001);
    expect(sites[0].cutBottom).toBe(1005);
  });
});

describe('环状跨原点', () => {
  it('BsaI 位点落在序列末尾时切口回绕', () => {
    const seq = buildWrappingBsaIPlasmid();
    const sites = findSitesForEnzyme(seq, enzyme('BsaI'), 'circular');
    const forward = sites.find((s) => s.strand === 1 && s.siteStart === PLASMID_LENGTH - 6);
    expect(forward).toBeDefined();
    // cutTop = 4726 + 7 = 4733 → 4733 % 4732 = 1；cutBottom = 4726 + 11 = 4737 → 5
    expect(forward?.cutTop).toBe(1);
    expect(forward?.cutBottom).toBe(5);
  });

  it('识别序列本身跨过原点也能命中', () => {
    // 长度 16 的环：末尾 "GA" + 开头 "ATTC" 拼成 GAATTC
    const seq = `ATTC${'G'.repeat(10)}GA`;
    expect(seq.length).toBe(16);
    const sites = findSitesForEnzyme(seq, enzyme('EcoRI'), 'circular');
    expect(sites).toHaveLength(1);
    expect(sites[0].siteStart).toBe(14);
    expect(sites[0].cutTop).toBe(15);
    // cutBottom = 14 + 5 = 19 → 19 % 16 = 3
    expect(sites[0].cutBottom).toBe(3);
  });

  it('线状序列上跨原点不会命中', () => {
    const seq = `ATTC${'G'.repeat(10)}GA`;
    expect(findSitesForEnzyme(seq, enzyme('EcoRI'), 'linear')).toHaveLength(0);
  });
});

describe('简并 / 未知碱基', () => {
  it('位点含 N → ambiguous = true', () => {
    const sites = findSitesForEnzyme('TTTGAANTC TTT'.replace(' ', ''), enzyme('EcoRI'), 'linear');
    expect(sites).toHaveLength(1);
    expect(sites[0].ambiguous).toBe(true);
    expect(sites[0].siteStart).toBe(3);
  });

  it('简并识别序列（AccI: GTMKAC）能匹配', () => {
    const accI = enzyme('AccI');
    // GTCGAC：M=C（{A,C} 之一）、K=G（{G,T} 之一）
    const sites = findSitesForEnzyme('AAAGTCGACCCC', accI, 'linear');
    expect(sites).toHaveLength(1);
    expect(sites[0].siteStart).toBe(3);
  });

  it('切口越界的线性序列被夹取到端点', () => {
    const aarI = enzyme('AarI'); // f5 = 11, 识别序列 7 bp
    const sites = findSitesForEnzyme('CACCTGCA', aarI, 'linear');
    expect(sites).toHaveLength(1);
    expect(sites[0].cutTop).toBe(8); // 11 越界 → clamp 到 len
    expect(sites[0].cutBottom).toBe(8);
  });
});

describe('批量扫描与性能', () => {
  it('findEnzymeSites 只返回有位点的酶', () => {
    const map = findEnzymeSites(PLASMID_SEQ, ENZYMES, 'circular');
    expect(map.get('EcoRI')).toHaveLength(1);
    expect(map.get('HindIII')).toHaveLength(1);
    for (const [, sites] of map) {
      expect(sites.length).toBeGreaterThan(0);
    }
  });

  it('maxSitesPerEnzyme 生效', () => {
    const seq = makeRandomSequence(4000, 31);
    const map = findEnzymeSites(seq, [enzyme('Sau3AI')], 'linear', { maxSitesPerEnzyme: 5 });
    expect(map.get('Sau3AI')?.length).toBe(5);
  });

  it('Sau3AI 位点坐标与手数一致', () => {
    const seq = 'AAAAGATCAAAAGATCAAAAGATC';
    const sites = findSitesForEnzyme(seq, enzyme('Sau3AI'), 'linear');
    expect(sites.map((s) => s.siteStart)).toEqual([4, 12, 20]);
  });

  it('428 酶 × 20 kb 环状扫描 ≤ 300 ms', () => {
    const t0 = performance.now();
    const map = findEnzymeSites(LONG_REFERENCE, ENZYMES, 'circular');
    const elapsed = performance.now() - t0;
    expect(map.size).toBeGreaterThan(10);
    expect(elapsed).toBeLessThan(300);
  });
});
